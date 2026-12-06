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
import { addCostLayer } from '../services/costLayerService.js';
import { createNotification, syncProductStockAlerts } from '../services/notificationService.js';
import { AppError, asyncHandler } from '../utils/errors.js';

const router = Router();

if (!fs.existsSync(env.uploadDir)) {
  fs.mkdirSync(env.uploadDir, { recursive: true });
}

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, env.uploadDir),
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

const createProductSchema = z.object({
  name: z.string().trim().min(2, 'Product name is required').max(200),
  categoryId: z.coerce.number().int().positive('Category is required'),
  purchasePrice: z.coerce.number().min(0, 'Purchase price cannot be negative'),
  sellingPrice: z.coerce.number().min(0, 'Selling price cannot be negative'),
  initialStockQuantity: z.coerce.number().int().min(0, 'Initial stock cannot be negative'),
  unit: z.string().trim().min(1, 'Unit of measurement is required').max(40),
  productCode: z.string().trim().max(60).optional().nullable(),
  barcode: z.string().trim().max(100).optional().nullable(),
  brand: z.string().trim().max(120).optional().nullable(),
  description: z.string().trim().max(2000).optional().nullable(),
  minStockAlert: z.coerce.number().int().min(0).optional(),
  imageUrl: z.string().trim().max(500).optional().nullable(),
});

const updateProductSchema = z.object({
  name: z.string().trim().min(2).max(200).optional(),
  categoryId: z.coerce.number().int().positive().optional(),
  purchasePrice: z.coerce.number().min(0).optional(),
  sellingPrice: z.coerce.number().min(0).optional(),
  unit: z.string().trim().min(1).max(40).optional(),
  productCode: z.string().trim().min(1).max(60).optional(),
  barcode: z.string().trim().max(100).optional().nullable(),
  brand: z.string().trim().max(120).optional().nullable(),
  description: z.string().trim().max(2000).optional().nullable(),
  minStockAlert: z.coerce.number().int().min(0).optional(),
  imageUrl: z.string().trim().max(500).optional().nullable(),
});

function sanitizeProductForRole<T extends Record<string, unknown>>(row: T, role: string) {
  const normalized = { ...row, is_active: Boolean(row.is_active) };
  if (role === 'SALESMAN') {
    const { purchase_price: _omit, ...rest } = normalized;
    return rest;
  }
  return normalized;
}

async function generateUniqueProductCode(): Promise<string> {
  for (let i = 0; i < 10; i++) {
    const code = `AQ-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    const exists = await queryOne('SELECT 1 FROM products WHERE product_code = ?', [code]);
    if (!exists) return code;
  }
  return `AQ-${Date.now().toString().slice(-6)}`;
}

router.get(
  '/',
  requireAuth,
  asyncHandler(async (req, res) => {
    const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
    const categoryId = req.query.categoryId ? Number(req.query.categoryId) : null;
    const stockStatus = typeof req.query.stockStatus === 'string' ? req.query.stockStatus : 'all';
    const includeInactive = req.query.includeInactive === 'true' && req.user!.role === 'ADMIN';
    const sortByRaw = typeof req.query.sortBy === 'string' ? req.query.sortBy : 'created_at';
    const sortOrder = req.query.sortOrder === 'asc' ? 'ASC' : 'DESC';

    const sortColumnMap: Record<string, string> = {
      name: 'p.name',
      price: 'p.selling_price',
      quantity: 'p.stock_quantity',
      created_at: 'p.created_at',
    };
    const sortColumn = sortColumnMap[sortByRaw] || 'p.created_at';

    const conditions: string[] = [];
    const params: unknown[] = [];

    if (!includeInactive) {
      conditions.push('p.is_active = 1');
    }

    if (search) {
      const pattern = `%${search}%`;
      params.push(pattern, pattern, pattern, pattern);
      conditions.push(
        `(LOWER(p.name) LIKE LOWER(?) OR LOWER(p.product_code) LIKE LOWER(?) OR LOWER(COALESCE(p.barcode, '')) LIKE LOWER(?) OR LOWER(COALESCE(p.brand, '')) LIKE LOWER(?))`
      );
    }

    if (categoryId && Number.isInteger(categoryId)) {
      params.push(categoryId);
      conditions.push('p.category_id = ?');
    }

    if (stockStatus === 'out') {
      conditions.push('p.stock_quantity = 0');
    } else if (stockStatus === 'low') {
      conditions.push('p.stock_quantity > 0 AND p.stock_quantity <= p.min_stock_alert');
    } else if (stockStatus === 'in') {
      conditions.push('p.stock_quantity > p.min_stock_alert');
    } else if (stockStatus === 'alert') {
      conditions.push('p.stock_quantity <= p.min_stock_alert');
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    const sql = `
      SELECT p.id, p.category_id, c.name AS category_name, p.name, p.product_code, p.barcode,
             p.brand, p.description, p.unit, p.purchase_price, p.selling_price,
             p.stock_quantity, p.min_stock_alert, p.image_url, p.is_active,
             p.created_at, p.updated_at
      FROM products p
      JOIN categories c ON c.id = p.category_id
      ${whereClause}
      ORDER BY ${sortColumn} ${sortOrder}, p.id DESC
    `;

    const rows = await query<Record<string, unknown>>(sql, params);
    const products = rows.map((r) => sanitizeProductForRole(r, req.user!.role));

    res.json({ products });
  })
);

router.get(
  '/:id',
  requireAuth,
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) throw new AppError(400, 'Invalid product ID');

    const prod = await queryOne<Record<string, unknown>>(
      `SELECT p.*, c.name AS category_name
       FROM products p
       JOIN categories c ON c.id = p.category_id
       WHERE p.id = ?`,
      [id]
    );

    if (!prod) throw new AppError(404, 'Product not found');
    if (!prod.is_active && req.user!.role !== 'ADMIN') {
      throw new AppError(404, 'Product not found');
    }

    res.json({ product: sanitizeProductForRole(prod, req.user!.role) });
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

    const productCode =
      data.productCode && data.productCode.trim()
        ? data.productCode.trim().toUpperCase()
        : await generateUniqueProductCode();

    const barcode = data.barcode && data.barcode.trim() ? data.barcode.trim() : null;
    const imageUrl = req.file ? `/uploads/${req.file.filename}` : data.imageUrl || null;

    const product = await withTransaction(async (db) => {
      const catCheck = await db.queryOne('SELECT id FROM categories WHERE id = ?', [data.categoryId]);
      if (!catCheck) {
        throw new AppError(400, 'Selected category does not exist');
      }

      const dupCode = await db.queryOne(
        'SELECT id FROM products WHERE UPPER(product_code) = UPPER(?)',
        [productCode]
      );
      if (dupCode) {
        throw new AppError(409, `Product code "${productCode}" already exists`);
      }

      if (barcode) {
        const dupBarcode = await db.queryOne('SELECT id FROM products WHERE barcode = ?', [barcode]);
        if (dupBarcode) {
          throw new AppError(409, `Barcode "${barcode}" is already assigned to another product`);
        }
      }

      const settings = await db.queryOne<{ default_min_stock: number }>(
        'SELECT default_min_stock FROM shop_settings WHERE id = 1'
      );
      const minStock = data.minStockAlert ?? settings?.default_min_stock ?? 10;

      const insertRes = await db.execute(
        `INSERT INTO products (
          category_id, name, product_code, barcode, brand, description, unit,
          purchase_price, selling_price, stock_quantity, min_stock_alert, image_url, created_by
        ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        [
          data.categoryId,
          data.name,
          productCode,
          barcode,
          data.brand || null,
          data.description || null,
          data.unit,
          data.purchasePrice,
          data.sellingPrice,
          data.initialStockQuantity,
          minStock,
          imageUrl,
          req.user!.id,
        ]
      );

      const created = (await db.queryOne<Record<string, unknown>>('SELECT * FROM products WHERE id = ?', [
        insertRes.insertId,
      ]))!;

      if (data.initialStockQuantity > 0) {
        await addCostLayer(db, {
          productId: Number(created.id),
          sourceType: 'INITIAL',
          unitCost: data.purchasePrice,
          quantity: data.initialStockQuantity,
        });

        await db.execute(
          `INSERT INTO stock_movements (
            product_id, previous_quantity, quantity_changed, new_quantity,
            movement_type, reason, reference_type, reference_id, user_id, user_role
          ) VALUES (?, 0, ?, ?, 'INITIAL', 'Initial opening stock', 'PRODUCT', ?, ?, ?)`,
          [created.id, data.initialStockQuantity, data.initialStockQuantity, String(created.id), req.user!.id, req.user!.role]
        );
      }

      await syncProductStockAlerts(db, {
        productId: Number(created.id),
        productName: String(created.name),
        productCode: String(created.product_code),
        unit: String(created.unit),
        newQuantity: Number(created.stock_quantity),
        minStockAlert: Number(created.min_stock_alert),
        isActive: Boolean(created.is_active),
        actorId: req.user!.id,
      });

      await logActivity(
        {
          userId: req.user!.id,
          username: req.user!.username,
          userRole: req.user!.role,
          actionType: 'PRODUCT_CREATED',
          description: `Added product "${created.name}" (${created.product_code}) with initial stock ${created.stock_quantity}`,
          entityType: 'PRODUCT',
          entityId: Number(created.id),
          metadata: { productCode: created.product_code, initialStock: created.stock_quantity },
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

      if (data.categoryId) {
        const catCheck = await db.queryOne('SELECT id FROM categories WHERE id = ?', [data.categoryId]);
        if (!catCheck) throw new AppError(400, 'Selected category does not exist');
      }

      const nextCode = data.productCode
        ? data.productCode.trim().toUpperCase()
        : String(current.product_code);
      if (nextCode !== current.product_code) {
        const dupCode = await db.queryOne(
          'SELECT id FROM products WHERE UPPER(product_code) = UPPER(?) AND id <> ?',
          [nextCode, id]
        );
        if (dupCode) {
          throw new AppError(409, `Product code "${nextCode}" already exists`);
        }
      }

      const nextBarcode =
        data.barcode !== undefined ? data.barcode?.trim() || null : (current.barcode as string | null);
      if (nextBarcode && nextBarcode !== current.barcode) {
        const dupBarcode = await db.queryOne(
          'SELECT id FROM products WHERE barcode = ? AND id <> ?',
          [nextBarcode, id]
        );
        if (dupBarcode) {
          throw new AppError(409, `Barcode "${nextBarcode}" is already in use`);
        }
      }

      const nextImageUrl = req.file
        ? `/uploads/${req.file.filename}`
        : data.imageUrl !== undefined
          ? data.imageUrl || null
          : current.image_url;

      await db.execute(
        `UPDATE products
         SET category_id = ?,
             name = ?,
             product_code = ?,
             barcode = ?,
             brand = ?,
             description = ?,
             unit = ?,
             purchase_price = ?,
             selling_price = ?,
             min_stock_alert = ?,
             image_url = ?,
             updated_at = NOW()
         WHERE id = ?`,
        [
          data.categoryId ?? current.category_id,
          data.name ?? current.name,
          nextCode,
          nextBarcode,
          data.brand !== undefined ? data.brand || null : current.brand,
          data.description !== undefined ? data.description || null : current.description,
          data.unit ?? current.unit,
          data.purchasePrice ?? current.purchase_price,
          data.sellingPrice ?? current.selling_price,
          data.minStockAlert ?? current.min_stock_alert,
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
        productCode: String(nextProd.product_code),
        unit: String(nextProd.unit),
        newQuantity: Number(nextProd.stock_quantity),
        minStockAlert: Number(nextProd.min_stock_alert),
        isActive: Boolean(nextProd.is_active),
        actorId: req.user!.id,
      });

      await logActivity(
        {
          userId: req.user!.id,
          username: req.user!.username,
          userRole: req.user!.role,
          actionType: 'PRODUCT_UPDATED',
          description: `Updated product "${nextProd.name}" (${nextProd.product_code})`,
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
        await createNotification(db, {
          type: 'PRODUCT_DEACTIVATED',
          title: `Product deactivated: ${prod.name}`,
          message: `${prod.name} (${prod.product_code}) was deactivated by ${req.user!.name}. Historical records remain preserved.`,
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
          productCode: String(prod.product_code),
          unit: String(prod.unit),
          newQuantity: Number(prod.stock_quantity),
          minStockAlert: Number(prod.min_stock_alert),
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
          description: `${prod.is_active ? 'Activated' : 'Deactivated'} product "${prod.name}" (${prod.product_code})`,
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

    await withTransaction(async (db) => {
      const prod = await db.queryOne<{ id: number; name: string; product_code: string }>(
        'SELECT id, name, product_code FROM products WHERE id = ?',
        [id]
      );
      if (!prod) throw new AppError(404, 'Product not found');

      const refs = await db.queryOne<{ sales_cnt: number; purch_cnt: number }>(
        `SELECT
           (SELECT COUNT(*) FROM sale_items WHERE product_id = ?) AS sales_cnt,
           (SELECT COUNT(*) FROM purchase_items WHERE product_id = ?) AS purch_cnt`,
        [id, id]
      );

      if ((refs?.sales_cnt || 0) > 0 || (refs?.purch_cnt || 0) > 0) {
        throw new AppError(
          409,
          'This product has historical sales or purchase records and cannot be deleted. Please deactivate it instead to preserve accounting history.'
        );
      }

      await db.execute('DELETE FROM stock_movements WHERE product_id = ?', [id]);
      await db.execute('DELETE FROM inventory_cost_layers WHERE product_id = ?', [id]);
      await db.execute('DELETE FROM products WHERE id = ?', [id]);

      await logActivity(
        {
          userId: req.user!.id,
          username: req.user!.username,
          userRole: req.user!.role,
          actionType: 'PRODUCT_DELETED',
          description: `Permanently deleted unused product "${prod.name}" (${prod.product_code})`,
          entityType: 'PRODUCT',
          entityId: id,
          ipAddress: req.ip,
        },
        db
      );
    });

    res.json({ message: 'Product deleted permanently' });
  })
);

export default router;
