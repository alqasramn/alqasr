import { Router } from 'express';
import crypto from 'crypto';
import fs from 'fs';
import multer from 'multer';
import path from 'path';
import { z } from 'zod';
import { env } from '../config/env.js';
import { query, queryOne, withTransaction } from '../db/pool.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { logActivity } from '../services/auditService.js';
import { createNotification, syncProductStockAlerts } from '../services/notificationService.js';
import { AppError, asyncHandler } from '../utils/errors.js';

const router = Router();

try {
  if (!fs.existsSync(env.uploadDir)) {
    fs.mkdirSync(env.uploadDir, { recursive: true });
  }
} catch {
  // Handled gracefully in read-only environments
}

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    if (!fs.existsSync(env.uploadDir)) {
      fs.mkdirSync(env.uploadDir, { recursive: true });
    }
    cb(null, env.uploadDir);
  },
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase() || '.png';
    cb(null, `prod_${Date.now()}_${crypto.randomBytes(4).toString('hex')}${ext}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 3 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const allowed = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
    if (allowed.includes(file.mimetype)) cb(null, true);
    else cb(new AppError(400, 'Only JPG, PNG, WEBP, and GIF images are allowed'));
  },
});

const createProductSchema = z
  .object({
    name: z.string().trim().min(2, 'Product name is required').max(200),
    unit: z.string().trim().min(1, 'Unit is required').max(40),
    sellingPrice: z.coerce.number().min(0, 'Selling price cannot be negative'),
    stockQuantity: z.coerce.number().int().min(0, 'Current stock cannot be negative'),
    minStockAlert: z.coerce.number().int().min(0, 'Minimum stock cannot be negative'),
    requiredStock: z.coerce.number().int().min(0, 'Required stock cannot be negative'),
    imageUrl: z.string().trim().max(500).optional().nullable(),
  })
  .refine((d) => d.requiredStock >= d.minStockAlert, {
    message: 'Required stock must be greater than or equal to minimum stock',
    path: ['requiredStock'],
  });

const updateProductSchema = z.object({
  name: z.string().trim().min(2, 'Product name is required').max(200).optional(),
  unit: z.string().trim().min(1).max(40).optional(),
  sellingPrice: z.coerce.number().min(0).optional(),
  stockQuantity: z.coerce.number().int().min(0).optional(),
  minStockAlert: z.coerce.number().int().min(0).optional(),
  requiredStock: z.coerce.number().int().min(0).optional(),
  imageUrl: z.string().trim().max(500).optional().nullable(),
});

router.get(
  '/',
  requireAuth,
  asyncHandler(async (req, res) => {
    const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
    const stockStatus = typeof req.query.stockStatus === 'string' ? req.query.stockStatus : 'all';
    const includeInactive = req.query.includeInactive === 'true' && req.user!.role === 'ADMIN';
    const sortByRaw = typeof req.query.sortBy === 'string' ? req.query.sortBy : 'name';
    const sortOrder = req.query.sortOrder === 'desc' ? 'DESC' : 'ASC';

    const sortColumnMap: Record<string, string> = {
      name: 'name',
      price: 'selling_price',
      quantity: 'stock_quantity',
      created_at: 'created_at',
    };
    const sortColumn = sortColumnMap[sortByRaw] || 'name';

    const conditions: string[] = [];
    const params: unknown[] = [];

    if (!includeInactive) {
      conditions.push('is_active = 1');
    }

    if (search) {
      params.push(`%${search}%`);
      conditions.push('LOWER(name) LIKE LOWER(?)');
    }

    if (stockStatus === 'out') {
      conditions.push('stock_quantity = 0');
    } else if (stockStatus === 'low') {
      conditions.push('stock_quantity > 0 AND stock_quantity <= min_stock_alert');
    } else if (stockStatus === 'in') {
      conditions.push('stock_quantity > min_stock_alert');
    } else if (stockStatus === 'alert') {
      conditions.push('stock_quantity <= min_stock_alert');
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    const rows = await query<Record<string, unknown>>(
      `SELECT id, name, unit, selling_price, stock_quantity, min_stock_alert, required_stock,
              image_url, is_active, created_at, updated_at
       FROM products
       ${whereClause}
       ORDER BY ${sortColumn} ${sortOrder}, id DESC`,
      params
    );

    res.json({
      products: rows.map((r) => ({ ...r, is_active: Boolean(r.is_active) })),
    });
  })
);

router.get(
  '/:id',
  requireAuth,
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) throw new AppError(400, 'Invalid product ID');

    const prod = await queryOne<Record<string, unknown>>('SELECT * FROM products WHERE id = ?', [id]);
    if (!prod) throw new AppError(404, 'Product not found');
    if (!prod.is_active && req.user!.role !== 'ADMIN') {
      throw new AppError(404, 'Product not found');
    }

    res.json({ product: { ...prod, is_active: Boolean(prod.is_active) } });
  })
);

router.post(
  '/',
  requireAuth,
  requireRole('ADMIN'),
  upload.single('image'),
  asyncHandler(async (req, res) => {
    const parsed = createProductSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new AppError(400, parsed.error.issues[0]?.message || 'Invalid product data', 'VALIDATION_ERROR');
    }
    const data = parsed.data;
    const imageUrl = req.file ? `/uploads/${req.file.filename}` : data.imageUrl || null;

    const product = await withTransaction(async (db) => {
      const dup = await db.queryOne('SELECT id FROM products WHERE LOWER(name) = LOWER(?)', [
        data.name,
      ]);
      if (dup) {
        throw new AppError(409, `A product named "${data.name}" already exists`);
      }

      const insertRes = await db.execute(
        `INSERT INTO products (
          name, unit, selling_price, stock_quantity, min_stock_alert, required_stock, image_url, created_by
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          data.name,
          data.unit,
          data.sellingPrice,
          data.stockQuantity,
          data.minStockAlert,
          data.requiredStock,
          imageUrl,
          req.user!.id,
        ]
      );

      const created = (await db.queryOne<Record<string, unknown>>(
        'SELECT * FROM products WHERE id = ?',
        [insertRes.insertId]
      ))!;

      await syncProductStockAlerts(db, {
        productId: Number(created.id),
        productName: String(created.name),
        unit: String(created.unit),
        newQuantity: Number(created.stock_quantity),
        minStockAlert: Number(created.min_stock_alert),
        requiredStock: Number(created.required_stock),
        isActive: Boolean(created.is_active),
        actorId: req.user!.id,
      });

      await logActivity(
        {
          userId: req.user!.id,
          username: req.user!.username,
          userRole: req.user!.role,
          actionType: 'PRODUCT_CREATED',
          description: `Added product "${created.name}" (${created.stock_quantity} ${created.unit})`,
          entityType: 'PRODUCT',
          entityId: Number(created.id),
          ipAddress: req.ip,
        },
        db
      );

      return { ...created, is_active: Boolean(created.is_active) };
    });

    res.status(201).json({ product });
  })
);

router.put(
  '/:id',
  requireAuth,
  requireRole('ADMIN'),
  upload.single('image'),
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) throw new AppError(400, 'Invalid product ID');

    const parsed = updateProductSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new AppError(400, parsed.error.issues[0]?.message || 'Invalid update payload', 'VALIDATION_ERROR');
    }
    const data = parsed.data;

    const updated = await withTransaction(async (db) => {
      const current = await db.queryOne<Record<string, unknown>>(
        'SELECT * FROM products WHERE id = ? FOR UPDATE',
        [id]
      );
      if (!current) throw new AppError(404, 'Product not found');

      const nextName = data.name ?? String(current.name);
      if (nextName.toLowerCase() !== String(current.name).toLowerCase()) {
        const dup = await db.queryOne(
          'SELECT id FROM products WHERE LOWER(name) = LOWER(?) AND id <> ?',
          [nextName, id]
        );
        if (dup) {
          throw new AppError(409, `Another product named "${nextName}" already exists`);
        }
      }

      const nextMin = data.minStockAlert ?? Number(current.min_stock_alert);
      const nextReq = data.requiredStock ?? Number(current.required_stock);
      if (nextReq < nextMin) {
        throw new AppError(400, 'Required stock must be greater than or equal to minimum stock');
      }

      const nextStock = data.stockQuantity ?? Number(current.stock_quantity);
      const nextImageUrl = req.file
        ? `/uploads/${req.file.filename}`
        : data.imageUrl !== undefined
          ? data.imageUrl || null
          : current.image_url;

      await db.execute(
        `UPDATE products
         SET name = ?,
             unit = ?,
             selling_price = ?,
             stock_quantity = ?,
             min_stock_alert = ?,
             required_stock = ?,
             image_url = ?,
             updated_at = NOW()
         WHERE id = ?`,
        [
          nextName,
          data.unit ?? current.unit,
          data.sellingPrice ?? current.selling_price,
          nextStock,
          nextMin,
          nextReq,
          nextImageUrl,
          id,
        ]
      );

      const nextProd = (await db.queryOne<Record<string, unknown>>(
        'SELECT * FROM products WHERE id = ?',
        [id]
      ))!;

      await syncProductStockAlerts(db, {
        productId: Number(nextProd.id),
        productName: String(nextProd.name),
        unit: String(nextProd.unit),
        newQuantity: Number(nextProd.stock_quantity),
        minStockAlert: Number(nextProd.min_stock_alert),
        requiredStock: Number(nextProd.required_stock),
        isActive: Boolean(nextProd.is_active),
        actorId: req.user!.id,
      });

      await logActivity(
        {
          userId: req.user!.id,
          username: req.user!.username,
          userRole: req.user!.role,
          actionType: 'PRODUCT_UPDATED',
          description: `Updated product "${nextProd.name}"`,
          entityType: 'PRODUCT',
          entityId: id,
          ipAddress: req.ip,
        },
        db
      );

      return { ...nextProd, is_active: Boolean(nextProd.is_active) };
    });

    res.json({ product: updated });
  })
);

router.patch(
  '/:id/status',
  requireAuth,
  requireRole('ADMIN'),
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) throw new AppError(400, 'Invalid product ID');

    const schema = z.object({ isActive: z.boolean() });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) throw new AppError(400, 'isActive boolean is required');

    const updated = await withTransaction(async (db) => {
      const existing = await db.queryOne('SELECT id FROM products WHERE id = ?', [id]);
      if (!existing) throw new AppError(404, 'Product not found');

      await db.execute('UPDATE products SET is_active = ?, updated_at = NOW() WHERE id = ?', [
        parsed.data.isActive ? 1 : 0,
        id,
      ]);

      const prod = (await db.queryOne<Record<string, unknown>>(
        'SELECT * FROM products WHERE id = ?',
        [id]
      ))!;

      if (!prod.is_active) {
        await db.execute(
          `UPDATE notifications SET is_resolved = 1, resolved_at = NOW()
           WHERE product_id = ? AND is_resolved = 0`,
          [id]
        );
        await createNotification(db, {
          type: 'PRODUCT_DEACTIVATED',
          title: `Product deactivated: ${prod.name}`,
          message: `${prod.name} was deactivated by ${req.user!.name}.`,
          severity: 'INFO',
          productId: Number(prod.id),
          entityType: 'PRODUCT',
          entityId: Number(prod.id),
          targetRole: 'ALL',
          createdBy: req.user!.id,
        });
      } else {
        await syncProductStockAlerts(db, {
          productId: Number(prod.id),
          productName: String(prod.name),
          unit: String(prod.unit),
          newQuantity: Number(prod.stock_quantity),
          minStockAlert: Number(prod.min_stock_alert),
          requiredStock: Number(prod.required_stock),
          isActive: Boolean(prod.is_active),
          actorId: req.user!.id,
        });
      }

      await logActivity(
        {
          userId: req.user!.id,
          username: req.user!.username,
          userRole: req.user!.role,
          actionType: prod.is_active ? 'PRODUCT_ACTIVATED' : 'PRODUCT_DEACTIVATED',
          description: `${prod.is_active ? 'Activated' : 'Deactivated'} product "${prod.name}"`,
          entityType: 'PRODUCT',
          entityId: id,
          ipAddress: req.ip,
        },
        db
      );

      return { ...prod, is_active: Boolean(prod.is_active) };
    });

    res.json({ product: updated });
  })
);

router.delete(
  '/:id',
  requireAuth,
  requireRole('ADMIN'),
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) throw new AppError(400, 'Invalid product ID');

    const result = await withTransaction(async (db) => {
      const prod = await db.queryOne<Record<string, unknown>>(
        'SELECT * FROM products WHERE id = ? FOR UPDATE',
        [id]
      );
      if (!prod) throw new AppError(404, 'Product not found');

      const refs = await db.queryOne<{ mov_cnt: number; count_cnt: number }>(
        `SELECT
           (SELECT COUNT(*) FROM stock_movements WHERE product_id = ?) AS mov_cnt,
           (SELECT COUNT(*) FROM daily_count_items WHERE product_id = ?) AS count_cnt`,
        [id, id]
      );

      if ((refs?.mov_cnt || 0) > 0 || (refs?.count_cnt || 0) > 0) {
        await db.execute('UPDATE products SET is_active = 0, updated_at = NOW() WHERE id = ?', [id]);
        await db.execute(
          `UPDATE notifications SET is_resolved = 1, resolved_at = NOW()
           WHERE product_id = ? AND is_resolved = 0`,
          [id]
        );
        await logActivity(
          {
            userId: req.user!.id,
            username: req.user!.username,
            userRole: req.user!.role,
            actionType: 'PRODUCT_DEACTIVATED',
            description: `Deactivated product "${prod.name}" instead of deleting to preserve movement history`,
            entityType: 'PRODUCT',
            entityId: id,
            ipAddress: req.ip,
          },
          db
        );
        return {
          deactivated: true,
          message: 'Product has movement history and was deactivated to preserve stock history.',
        };
      }

      await db.execute('DELETE FROM products WHERE id = ?', [id]);
      await logActivity(
        {
          userId: req.user!.id,
          username: req.user!.username,
          userRole: req.user!.role,
          actionType: 'PRODUCT_DELETED',
          description: `Permanently deleted unused product "${prod.name}"`,
          entityType: 'PRODUCT',
          entityId: id,
          ipAddress: req.ip,
        },
        db
      );

      return { deactivated: false, message: 'Product deleted permanently' };
    });

    res.json(result);
  })
);

export default router;
