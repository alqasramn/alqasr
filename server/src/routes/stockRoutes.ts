import { Router } from 'express';
import { z } from 'zod';
import { query, withTransaction } from '../db/pool.js';
import { requireAuth } from '../middleware/auth.js';
import { validateBody } from '../middleware/validate.js';
import { logActivity } from '../services/auditService.js';
import { addCostLayer, consumeCostLayersFIFO } from '../services/costLayerService.js';
import { createNotification, syncProductStockAlerts } from '../services/notificationService.js';
import { AppError, asyncHandler } from '../utils/errors.js';

const router = Router();

const stockInSchema = z.object({
  productId: z.coerce.number().int().positive('Product is required'),
  quantity: z.coerce.number().int().positive('Quantity must be greater than 0'),
  purchaseReference: z.string().trim().max(100).optional().nullable(),
  supplierInfo: z.string().trim().max(200).optional().nullable(),
  unitCost: z.coerce.number().min(0).optional(),
  notes: z.string().trim().max(500).optional().nullable(),
});

const stockOutSchema = z.object({
  productId: z.coerce.number().int().positive('Product is required'),
  quantity: z.coerce.number().int().positive('Quantity must be greater than 0'),
  reason: z.string().trim().min(2, 'Reason is required').max(255),
  notes: z.string().trim().max(500).optional().nullable(),
});

const stockAdjustSchema = z.object({
  productId: z.coerce.number().int().positive('Product is required'),
  newQuantity: z.coerce.number().int().min(0, 'Stock quantity cannot be negative'),
  reason: z.enum([
    'Physical stock mismatch',
    'Damaged items',
    'Missing items',
    'Counting errors',
    'Other',
  ]),
  notes: z.string().trim().max(500).optional().nullable(),
});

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

    if (req.user!.role === 'SALESMAN') {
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
      `SELECT sm.*, p.name AS product_name, p.product_code, p.unit,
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

    const effectiveUnitCost =
      req.user!.role === 'ADMIN' && data.unitCost !== undefined ? data.unitCost : undefined;

    const movement = await withTransaction(async (db) => {
      const prod = await db.queryOne<Record<string, unknown>>(
        'SELECT * FROM products WHERE id = ? FOR UPDATE',
        [data.productId]
      );
      if (!prod) throw new AppError(404, 'Product not found');
      if (!prod.is_active) {
        throw new AppError(400, 'Cannot update stock for a deactivated product');
      }

      const prevQty = Number(prod.stock_quantity);
      const newQty = prevQty + data.quantity;
      const costToUse = effectiveUnitCost ?? Number(prod.purchase_price);

      await db.execute(
        'UPDATE products SET stock_quantity = ?, purchase_price = ?, updated_at = NOW() WHERE id = ?',
        [newQty, costToUse, prod.id]
      );

      await addCostLayer(db, {
        productId: Number(prod.id),
        sourceType: 'STOCK_IN',
        unitCost: costToUse,
        quantity: data.quantity,
      });

      const movRes = await db.execute(
        `INSERT INTO stock_movements (
          product_id, previous_quantity, quantity_changed, new_quantity,
          movement_type, reason, reference_type, reference_id, supplier_info, notes,
          user_id, user_role
        ) VALUES (?, ?, ?, ?, 'STOCK_IN', ?, 'STOCK_IN', ?, ?, ?, ?, ?)`,
        [
          prod.id,
          prevQty,
          data.quantity,
          newQty,
          data.purchaseReference ? `Stock received (Ref: ${data.purchaseReference})` : 'Stock received',
          data.purchaseReference || null,
          data.supplierInfo || null,
          data.notes || null,
          req.user!.id,
          req.user!.role,
        ]
      );

      const createdMov = (await db.queryOne('SELECT * FROM stock_movements WHERE id = ?', [
        movRes.insertId,
      ]))!;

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

      await createNotification(db, {
        type: 'STOCK_IN',
        title: `Stock received: ${prod.name}`,
        message: `${req.user!.name} added +${data.quantity} ${prod.unit}(s) to ${prod.name} (New stock: ${newQty}).`,
        severity: 'SUCCESS',
        productId: Number(prod.id),
        entityType: 'STOCK_MOVEMENT',
        entityId: movRes.insertId,
        targetRole: 'ADMIN',
        createdBy: req.user!.id,
      });

      await logActivity(
        {
          userId: req.user!.id,
          username: req.user!.username,
          userRole: req.user!.role,
          actionType: 'STOCK_IN',
          description: `Added ${data.quantity} ${prod.unit}(s) to "${prod.name}" (${prevQty} → ${newQty})`,
          entityType: 'PRODUCT',
          entityId: Number(prod.id),
          metadata: { previousQuantity: prevQty, quantityAdded: data.quantity, newQuantity: newQty },
          ipAddress: req.ip,
        },
        db
      );

      return createdMov;
    });

    res.status(201).json({ movement });
  })
);

router.post(
  '/out',
  requireAuth,
  validateBody(stockOutSchema),
  asyncHandler(async (req, res) => {
    const data = req.body as z.infer<typeof stockOutSchema>;

    const movement = await withTransaction(async (db) => {
      const prod = await db.queryOne<Record<string, unknown>>(
        'SELECT * FROM products WHERE id = ? FOR UPDATE',
        [data.productId]
      );
      if (!prod) throw new AppError(404, 'Product not found');
      if (!prod.is_active) {
        throw new AppError(400, 'Cannot update stock for a deactivated product');
      }

      const prevQty = Number(prod.stock_quantity);
      if (prevQty < data.quantity) {
        throw new AppError(
          400,
          `Insufficient stock for "${prod.name}". Available: ${prevQty}, requested deduction: ${data.quantity}. Negative stock is not allowed.`
        );
      }

      const newQty = prevQty - data.quantity;

      await db.execute('UPDATE products SET stock_quantity = ?, updated_at = NOW() WHERE id = ?', [
        newQty,
        prod.id,
      ]);

      await consumeCostLayersFIFO(db, Number(prod.id), data.quantity, Number(prod.purchase_price));

      const movRes = await db.execute(
        `INSERT INTO stock_movements (
          product_id, previous_quantity, quantity_changed, new_quantity,
          movement_type, reason, notes, user_id, user_role
        ) VALUES (?, ?, ?, ?, 'STOCK_OUT', ?, ?, ?, ?)`,
        [
          prod.id,
          prevQty,
          -data.quantity,
          newQty,
          data.reason,
          data.notes || null,
          req.user!.id,
          req.user!.role,
        ]
      );

      const createdMov = (await db.queryOne('SELECT * FROM stock_movements WHERE id = ?', [
        movRes.insertId,
      ]))!;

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

      await logActivity(
        {
          userId: req.user!.id,
          username: req.user!.username,
          userRole: req.user!.role,
          actionType: 'STOCK_OUT',
          description: `Deducted ${data.quantity} ${prod.unit}(s) from "${prod.name}" (${prevQty} → ${newQty}). Reason: ${data.reason}`,
          entityType: 'PRODUCT',
          entityId: Number(prod.id),
          metadata: {
            previousQuantity: prevQty,
            quantityChanged: -data.quantity,
            newQuantity: newQty,
            reason: data.reason,
          },
          ipAddress: req.ip,
        },
        db
      );

      return createdMov;
    });

    res.status(201).json({ movement });
  })
);

router.post(
  '/adjust',
  requireAuth,
  validateBody(stockAdjustSchema),
  asyncHandler(async (req, res) => {
    const data = req.body as z.infer<typeof stockAdjustSchema>;

    const movement = await withTransaction(async (db) => {
      const prod = await db.queryOne<Record<string, unknown>>(
        'SELECT * FROM products WHERE id = ? FOR UPDATE',
        [data.productId]
      );
      if (!prod) throw new AppError(404, 'Product not found');
      if (!prod.is_active) {
        throw new AppError(400, 'Cannot adjust stock for a deactivated product');
      }

      const prevQty = Number(prod.stock_quantity);
      const delta = data.newQuantity - prevQty;
      if (delta === 0) {
        throw new AppError(400, 'New quantity matches current stock quantity; no adjustment needed');
      }
      if (data.newQuantity < 0) {
        throw new AppError(400, 'Negative stock is not allowed');
      }

      await db.execute('UPDATE products SET stock_quantity = ?, updated_at = NOW() WHERE id = ?', [
        data.newQuantity,
        prod.id,
      ]);

      if (delta > 0) {
        await addCostLayer(db, {
          productId: Number(prod.id),
          sourceType: 'ADJUSTMENT',
          unitCost: Number(prod.purchase_price),
          quantity: delta,
        });
      } else {
        await consumeCostLayersFIFO(db, Number(prod.id), Math.abs(delta), Number(prod.purchase_price));
      }

      const movRes = await db.execute(
        `INSERT INTO stock_movements (
          product_id, previous_quantity, quantity_changed, new_quantity,
          movement_type, reason, notes, user_id, user_role
        ) VALUES (?, ?, ?, ?, 'ADJUSTMENT', ?, ?, ?, ?)`,
        [
          prod.id,
          prevQty,
          delta,
          data.newQuantity,
          data.reason,
          data.notes || null,
          req.user!.id,
          req.user!.role,
        ]
      );

      const createdMov = (await db.queryOne('SELECT * FROM stock_movements WHERE id = ?', [
        movRes.insertId,
      ]))!;

      await syncProductStockAlerts(db, {
        productId: Number(prod.id),
        productName: String(prod.name),
        productCode: String(prod.product_code),
        unit: String(prod.unit),
        newQuantity: data.newQuantity,
        minStockAlert: Number(prod.min_stock_alert),
        isActive: Boolean(prod.is_active),
        actorId: req.user!.id,
      });

      await createNotification(db, {
        type: 'STOCK_ADJUSTMENT',
        title: `Stock adjustment: ${prod.name}`,
        message: `${req.user!.name} adjusted ${prod.name} from ${prevQty} to ${data.newQuantity} (${data.reason}).`,
        severity: delta < 0 ? 'WARNING' : 'INFO',
        productId: Number(prod.id),
        entityType: 'STOCK_MOVEMENT',
        entityId: movRes.insertId,
        targetRole: 'ADMIN',
        createdBy: req.user!.id,
      });

      await logActivity(
        {
          userId: req.user!.id,
          username: req.user!.username,
          userRole: req.user!.role,
          actionType: 'STOCK_ADJUSTMENT',
          description: `Adjusted "${prod.name}" stock ${prevQty} → ${data.newQuantity} (${data.reason})`,
          entityType: 'PRODUCT',
          entityId: Number(prod.id),
          metadata: { previousQuantity: prevQty, delta, newQuantity: data.newQuantity, reason: data.reason },
          ipAddress: req.ip,
        },
        db
      );

      return createdMov;
    });

    res.status(201).json({ movement });
  })
);

export default router;
