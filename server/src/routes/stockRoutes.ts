import { Router } from 'express';
import { z } from 'zod';
import { DbClient, query, withTransaction } from '../db/pool.js';
import { requireAuth } from '../middleware/auth.js';
import { validateBody } from '../middleware/validate.js';
import { logActivity } from '../services/auditService.js';
import { createNotification, syncProductStockAlerts } from '../services/notificationService.js';
import { AuthUser } from '../types/index.js';
import { AppError, asyncHandler } from '../utils/errors.js';

const router = Router();

const ADJUST_REASONS = [
  'Damaged items',
  'Missing items',
  'Physical stock mismatch',
  'Counting errors',
  'Other',
] as const;

const stockInSchema = z.object({
  productId: z.coerce.number().int().positive('Product is required'),
  quantity: z.coerce.number().int().positive('Quantity must be greater than 0'),
  supplierName: z.string().trim().max(200).optional().nullable(),
  notes: z.string().trim().max(500).optional().nullable(),
});

const stockOutSchema = z.object({
  productId: z.coerce.number().int().positive('Product is required'),
  quantity: z.coerce.number().int().positive('Quantity must be greater than 0'),
  notes: z.string().trim().max(500).optional().nullable(),
});

const stockAdjustSchema = z.object({
  productId: z.coerce.number().int().positive('Product is required'),
  newQuantity: z.coerce.number().int().min(0, 'Stock quantity cannot be negative'),
  reason: z.enum(ADJUST_REASONS),
  notes: z.string().trim().max(500).optional().nullable(),
});

const bulkItemSchema = z.discriminatedUnion('movementType', [
  z.object({
    movementType: z.literal('STOCK_IN'),
    productId: z.coerce.number().int().positive(),
    quantity: z.coerce.number().int().positive('Quantity must be greater than 0'),
    supplierName: z.string().trim().max(200).optional().nullable(),
    notes: z.string().trim().max(500).optional().nullable(),
  }),
  z.object({
    movementType: z.literal('STOCK_OUT'),
    productId: z.coerce.number().int().positive(),
    quantity: z.coerce.number().int().positive('Quantity must be greater than 0'),
    notes: z.string().trim().max(500).optional().nullable(),
  }),
  z.object({
    movementType: z.literal('ADJUSTMENT'),
    productId: z.coerce.number().int().positive(),
    newQuantity: z.coerce.number().int().min(0, 'Counted quantity cannot be negative'),
    reason: z.enum(ADJUST_REASONS),
    notes: z.string().trim().max(500).optional().nullable(),
  }),
]);

const bulkStockSchema = z.object({
  items: z.array(bulkItemSchema).min(1, 'Select at least one product to update'),
});

type BulkItem = z.infer<typeof bulkItemSchema>;

async function applySingleStockChange(
  db: DbClient,
  item: BulkItem,
  actor: AuthUser,
  ipAddress?: string
) {
  const prod = await db.queryOne<Record<string, unknown>>(
    'SELECT * FROM products WHERE id = ? FOR UPDATE',
    [item.productId]
  );
  if (!prod) throw new AppError(404, `Product ID ${item.productId} not found`);
  if (!prod.is_active) {
    throw new AppError(400, `Cannot update stock for deactivated product "${prod.name}"`);
  }

  const prevQty = Number(prod.stock_quantity);
  let newQty = prevQty;
  let delta = 0;
  let reason = '';
  let supplierName: string | null = null;

  if (item.movementType === 'STOCK_IN') {
    delta = item.quantity;
    newQty = prevQty + delta;
    reason = 'Stock received';
    supplierName = item.supplierName?.trim() || null;
  } else if (item.movementType === 'STOCK_OUT') {
    if (prevQty < item.quantity) {
      throw new AppError(
        400,
        `Insufficient stock for "${prod.name}". Available: ${prevQty}, requested deduction: ${item.quantity}. Negative stock is not allowed.`
      );
    }
    delta = -item.quantity;
    newQty = prevQty + delta;
    reason = 'Stock issued';
  } else {
    newQty = item.newQuantity;
    delta = newQty - prevQty;
    if (delta === 0) {
      throw new AppError(
        400,
        `Counted quantity for "${prod.name}" matches current stock (${prevQty}); no adjustment needed.`
      );
    }
    reason = item.reason;
  }

  await db.execute('UPDATE products SET stock_quantity = ?, updated_at = NOW() WHERE id = ?', [
    newQty,
    prod.id,
  ]);

  const movRes = await db.execute(
    `INSERT INTO stock_movements (
      product_id, previous_quantity, quantity_changed, new_quantity,
      movement_type, reason, supplier_name, notes, user_id, user_role
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      prod.id,
      prevQty,
      delta,
      newQty,
      item.movementType,
      reason,
      supplierName,
      item.notes?.trim() || null,
      actor.id,
      actor.role,
    ]
  );

  const movement = (await db.queryOne('SELECT * FROM stock_movements WHERE id = ?', [
    movRes.insertId,
  ]))!;

  await syncProductStockAlerts(db, {
    productId: Number(prod.id),
    productName: String(prod.name),
    unit: String(prod.unit),
    newQuantity: newQty,
    minStockAlert: Number(prod.min_stock_alert),
    requiredStock: Number(prod.required_stock),
    isActive: Boolean(prod.is_active),
    actorId: actor.id,
  });

  if (item.movementType === 'STOCK_IN') {
    await createNotification(db, {
      type: 'STOCK_IN',
      title: `Stock received: ${prod.name}`,
      message: `${actor.name} added +${delta} ${prod.unit} to ${prod.name} (New stock: ${newQty}).`,
      severity: 'SUCCESS',
      productId: Number(prod.id),
      entityType: 'STOCK_MOVEMENT',
      entityId: movRes.insertId,
      targetRole: 'ADMIN',
      createdBy: actor.id,
    });
  } else if (item.movementType === 'ADJUSTMENT') {
    await createNotification(db, {
      type: 'STOCK_ADJUSTMENT',
      title: `Stock adjusted: ${prod.name}`,
      message: `${actor.name} adjusted ${prod.name} from ${prevQty} to ${newQty} (${reason}).`,
      severity: delta < 0 ? 'WARNING' : 'INFO',
      productId: Number(prod.id),
      entityType: 'STOCK_MOVEMENT',
      entityId: movRes.insertId,
      targetRole: 'ADMIN',
      createdBy: actor.id,
    });
  }

  await logActivity(
    {
      userId: actor.id,
      username: actor.username,
      userRole: actor.role,
      actionType: item.movementType === 'ADJUSTMENT' ? 'STOCK_ADJUSTMENT' : item.movementType,
      description: `${item.movementType}: "${prod.name}" ${prevQty} → ${newQty} (${reason})`,
      entityType: 'PRODUCT',
      entityId: Number(prod.id),
      metadata: { previousQuantity: prevQty, quantityChanged: delta, newQuantity: newQty, reason },
      ipAddress,
    },
    db
  );

  return movement;
}

router.get(
  '/movements',
  requireAuth,
  asyncHandler(async (req, res) => {
    const productId = req.query.productId ? Number(req.query.productId) : null;
    const movementType = typeof req.query.movementType === 'string' ? req.query.movementType : null;
    const userIdFilter = req.query.userId ? Number(req.query.userId) : null;
    const fromDate = typeof req.query.fromDate === 'string' ? req.query.fromDate : null;
    const toDate = typeof req.query.toDate === 'string' ? req.query.toDate : null;
    const limit = Math.min(Number(req.query.limit || 100), 500);

    const conditions: string[] = [];
    const params: unknown[] = [];

    if (req.user!.role === 'STAFF') {
      params.push(req.user!.id);
      conditions.push('sm.user_id = ?');
    } else if (userIdFilter && Number.isInteger(userIdFilter)) {
      params.push(userIdFilter);
      conditions.push('sm.user_id = ?');
    }

    if (productId && Number.isInteger(productId)) {
      params.push(productId);
      conditions.push('sm.product_id = ?');
    }

    if (movementType && movementType !== 'ALL') {
      params.push(movementType);
      conditions.push('sm.movement_type = ?');
    }

    if (fromDate) {
      params.push(fromDate);
      conditions.push('sm.created_at >= CAST(? AS DATE)');
    }

    if (toDate) {
      params.push(toDate);
      conditions.push('sm.created_at < DATE_ADD(CAST(? AS DATE), INTERVAL 1 DAY)');
    }

    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    params.push(limit);

    const movements = await query(
      `SELECT sm.*, p.name AS product_name, p.unit,
              u.name AS user_name, u.username
       FROM stock_movements sm
       JOIN products p ON p.id = sm.product_id
       JOIN users u ON u.id = sm.user_id
       ${where}
       ORDER BY sm.created_at DESC, sm.id DESC
       LIMIT ?`,
      params
    );

    res.json({ movements });
  })
);

router.post(
  '/in',
  requireAuth,
  validateBody(stockInSchema),
  asyncHandler(async (req, res) => {
    const data = req.body as z.infer<typeof stockInSchema>;
    const movement = await withTransaction((db) =>
      applySingleStockChange(
        db,
        {
          movementType: 'STOCK_IN',
          productId: data.productId,
          quantity: data.quantity,
          supplierName: data.supplierName,
          notes: data.notes,
        },
        req.user!,
        req.ip
      )
    );
    res.status(201).json({ movement });
  })
);

router.post(
  '/out',
  requireAuth,
  validateBody(stockOutSchema),
  asyncHandler(async (req, res) => {
    const data = req.body as z.infer<typeof stockOutSchema>;
    const movement = await withTransaction((db) =>
      applySingleStockChange(
        db,
        {
          movementType: 'STOCK_OUT',
          productId: data.productId,
          quantity: data.quantity,
          notes: data.notes,
        },
        req.user!,
        req.ip
      )
    );
    res.status(201).json({ movement });
  })
);

router.post(
  '/adjust',
  requireAuth,
  validateBody(stockAdjustSchema),
  asyncHandler(async (req, res) => {
    const data = req.body as z.infer<typeof stockAdjustSchema>;
    const movement = await withTransaction((db) =>
      applySingleStockChange(
        db,
        {
          movementType: 'ADJUSTMENT',
          productId: data.productId,
          newQuantity: data.newQuantity,
          reason: data.reason,
          notes: data.notes,
        },
        req.user!,
        req.ip
      )
    );
    res.status(201).json({ movement });
  })
);

router.post(
  '/bulk',
  requireAuth,
  validateBody(bulkStockSchema),
  asyncHandler(async (req, res) => {
    const data = req.body as z.infer<typeof bulkStockSchema>;

    // Sort items deterministically by productId to avoid lock contention across concurrent requests
    const sortedItems = [...data.items].sort((a, b) => a.productId - b.productId);

    const movements = await withTransaction(async (db) => {
      const results = [];
      for (const item of sortedItems) {
        const mv = await applySingleStockChange(db, item, req.user!, req.ip);
        results.push(mv);
      }
      return results;
    });

    res.status(201).json({ movements, count: movements.length });
  })
);

export default router;
