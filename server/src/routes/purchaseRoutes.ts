import { Router } from 'express';
import crypto from 'crypto';
import { z } from 'zod';
import { execute, query, queryOne, withTransaction } from '../db/pool.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { validateBody } from '../middleware/validate.js';
import { logActivity } from '../services/auditService.js';
import { addCostLayer } from '../services/costLayerService.js';
import { createNotification, syncProductStockAlerts } from '../services/notificationService.js';
import { AppError, asyncHandler } from '../utils/errors.js';

const router = Router();

const supplierSchema = z.object({
  name: z.string().trim().min(2, 'Supplier name is required').max(160),
  phone: z.string().trim().max(40).optional().nullable(),
  email: z.string().trim().max(150).optional().nullable(),
  address: z.string().trim().max(400).optional().nullable(),
  notes: z.string().trim().max(500).optional().nullable(),
});

const createPurchaseSchema = z.object({
  supplierId: z.coerce.number().int().positive().optional().nullable(),
  supplierName: z.string().trim().max(160).optional().nullable(),
  invoiceRef: z.string().trim().max(100).optional().nullable(),
  notes: z.string().trim().max(500).optional().nullable(),
  purchaseDate: z.string().optional(),
  items: z
    .array(
      z.object({
        productId: z.coerce.number().int().positive(),
        quantity: z.coerce.number().int().positive(),
        unitCost: z.coerce.number().min(0),
      })
    )
    .min(1, 'At least one purchase item is required'),
});

router.use(requireAuth, requireRole('ADMIN'));

router.get(
  '/suppliers',
  asyncHandler(async (_req, res) => {
    const suppliers = await query('SELECT * FROM suppliers ORDER BY name ASC');
    res.json({ suppliers });
  })
);

router.post(
  '/suppliers',
  validateBody(supplierSchema),
  asyncHandler(async (req, res) => {
    const data = req.body as z.infer<typeof supplierSchema>;
    const insertRes = await execute(
      `INSERT INTO suppliers (name, phone, email, address, notes) VALUES (?, ?, ?, ?, ?)`,
      [data.name, data.phone || null, data.email || null, data.address || null, data.notes || null]
    );
    const supplier = await queryOne('SELECT * FROM suppliers WHERE id = ?', [insertRes.insertId]);
    res.status(201).json({ supplier });
  })
);

router.get(
  '/',
  asyncHandler(async (req, res) => {
    const limit = Math.min(Number(req.query.limit || 100), 300);
    const purchases = await query(
      `SELECT p.*, u.name AS created_by_name,
              (SELECT COUNT(*) FROM purchase_items pi WHERE pi.purchase_id = p.id) AS item_count
       FROM purchases p
       JOIN users u ON u.id = p.created_by
       ORDER BY p.purchase_date DESC, p.id DESC
       LIMIT ?`,
      [limit]
    );
    res.json({ purchases });
  })
);

router.get(
  '/:id',
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) throw new AppError(400, 'Invalid purchase ID');

    const purchase = await queryOne(
      `SELECT p.*, u.name AS created_by_name
       FROM purchases p
       JOIN users u ON u.id = p.created_by
       WHERE p.id = ?`,
      [id]
    );
    if (!purchase) throw new AppError(404, 'Purchase record not found');

    const items = await query(
      `SELECT pi.*, pr.name AS product_name, pr.product_code, pr.unit
       FROM purchase_items pi
       JOIN products pr ON pr.id = pi.product_id
       WHERE pi.purchase_id = ?`,
      [id]
    );

    res.json({ purchase, items });
  })
);

router.post(
  '/',
  validateBody(createPurchaseSchema),
  asyncHandler(async (req, res) => {
    const data = req.body as z.infer<typeof createPurchaseSchema>;

    const created = await withTransaction(async (db) => {
      let supplierName = data.supplierName?.trim() || null;
      if (data.supplierId) {
        const sRow = await db.queryOne<{ name: string }>('SELECT name FROM suppliers WHERE id = ?', [
          data.supplierId,
        ]);
        if (!sRow) throw new AppError(400, 'Supplier not found');
        supplierName = sRow.name;
      }

      const purchaseNumber = `PUR-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${crypto
        .randomBytes(2)
        .toString('hex')
        .toUpperCase()}`;

      let totalAmount = 0;
      for (const item of data.items) {
        totalAmount += item.quantity * item.unitCost;
      }
      totalAmount = Math.round(totalAmount * 100) / 100;

      const purchaseDate = data.purchaseDate ? new Date(data.purchaseDate) : new Date();

      const purchInsert = await db.execute(
        `INSERT INTO purchases (
          purchase_number, supplier_id, supplier_name, invoice_ref, total_amount, notes, created_by, purchase_date
        ) VALUES (?,?,?,?,?,?,?,?)`,
        [
          purchaseNumber,
          data.supplierId || null,
          supplierName || 'Direct Supplier',
          data.invoiceRef || null,
          totalAmount,
          data.notes || null,
          req.user!.id,
          purchaseDate,
        ]
      );
      const purchase = (await db.queryOne<Record<string, unknown>>(
        'SELECT * FROM purchases WHERE id = ?',
        [purchInsert.insertId]
      ))!;

      for (const item of data.items) {
        const prod = await db.queryOne<Record<string, unknown>>(
          'SELECT * FROM products WHERE id = ? FOR UPDATE',
          [item.productId]
        );
        if (!prod) throw new AppError(404, `Product ${item.productId} not found`);

        const lineTotal = Math.round(item.quantity * item.unitCost * 100) / 100;
        await db.execute(
          `INSERT INTO purchase_items (purchase_id, product_id, quantity, unit_cost, line_total)
           VALUES (?,?,?,?,?)`,
          [purchase.id, item.productId, item.quantity, item.unitCost, lineTotal]
        );

        const prevQty = Number(prod.stock_quantity);
        const newQty = prevQty + item.quantity;

        await db.execute(
          'UPDATE products SET stock_quantity = ?, purchase_price = ?, updated_at = NOW() WHERE id = ?',
          [newQty, item.unitCost, prod.id]
        );

        await addCostLayer(db, {
          productId: Number(prod.id),
          sourceType: 'PURCHASE',
          sourceId: Number(purchase.id),
          unitCost: item.unitCost,
          quantity: item.quantity,
        });

        await db.execute(
          `INSERT INTO stock_movements (
            product_id, previous_quantity, quantity_changed, new_quantity,
            movement_type, reason, reference_type, reference_id, supplier_info, notes,
            user_id, user_role
          ) VALUES (?,?,?,?,'PURCHASE',?,'PURCHASE',?,?,?,?,?)`,
          [
            prod.id,
            prevQty,
            item.quantity,
            newQty,
            `Purchase ${purchaseNumber}`,
            String(purchase.id),
            supplierName || null,
            data.notes || null,
            req.user!.id,
            req.user!.role,
          ]
        );

        await syncProductStockAlerts(db, {
          productId: Number(prod.id),
          productName: String(prod.name),
          productCode: String(prod.product_code),
          unit: String(prod.unit),
          newQuantity: newQty,
          minStockAlert: Number(prod.min_stock_alert),
          isActive: Boolean(prod.is_active),
          actorId: req.user!.id,
        });
      }

      await createNotification(db, {
        type: 'STOCK_IN',
        title: `Purchase recorded: ${purchaseNumber}`,
        message: `Purchase ${purchaseNumber} from ${supplierName || 'Supplier'} added ${data.items.length} product line(s).`,
        severity: 'SUCCESS',
        entityType: 'PURCHASE',
        entityId: Number(purchase.id),
        targetRole: 'ADMIN',
        createdBy: req.user!.id,
      });

      await logActivity(
        {
          userId: req.user!.id,
          username: req.user!.username,
          userRole: req.user!.role,
          actionType: 'PURCHASE_CREATED',
          description: `Recorded purchase ${purchaseNumber} (${data.items.length} item(s), total ${totalAmount.toFixed(2)})`,
          entityType: 'PURCHASE',
          entityId: Number(purchase.id),
          ipAddress: req.ip,
        },
        db
      );

      return purchase;
    });

    res.status(201).json({ purchase: created });
  })
);

export default router;
