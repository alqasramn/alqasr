import { DbClient } from '../db/pool.js';

interface StockNotificationCheckInput {
  productId: number;
  productName: string;
  unit: string;
  newQuantity: number;
  minStockAlert: number;
  requiredStock: number;
  isActive: boolean | number;
  actorId: number;
}

/**
 * Evaluates product stock levels after any inventory change.
 * Prevents duplicate unresolved LOW_STOCK or OUT_OF_STOCK notifications for the same product,
 * and automatically resolves old alerts when stock is replenished above minStockAlert.
 */
export async function syncProductStockAlerts(
  db: DbClient,
  input: StockNotificationCheckInput
): Promise<void> {
  if (!input.isActive) {
    return;
  }

  if (input.newQuantity === 0) {
    await db.execute(
      `UPDATE notifications
       SET is_resolved = 1, resolved_at = NOW()
       WHERE product_id = ? AND type = 'LOW_STOCK' AND is_resolved = 0`,
      [input.productId]
    );

    const existingOut = await db.queryOne<{ id: number }>(
      `SELECT id FROM notifications
       WHERE product_id = ? AND type = 'OUT_OF_STOCK' AND is_resolved = 0
       LIMIT 1`,
      [input.productId]
    );

    if (!existingOut) {
      await db.execute(
        `INSERT INTO notifications (
          type, title, message, severity, product_id, entity_type, entity_id, target_role, created_by
        ) VALUES ('OUT_OF_STOCK', ?, ?, 'CRITICAL', ?, 'PRODUCT', ?, 'ALL', ?)`,
        [
          `Out of stock: ${input.productName}`,
          `${input.productName} has 0 ${input.unit} remaining (target: ${input.requiredStock}).`,
          input.productId,
          String(input.productId),
          input.actorId,
        ]
      );
    }
    return;
  }

  if (input.newQuantity <= input.minStockAlert) {
    await db.execute(
      `UPDATE notifications
       SET is_resolved = 1, resolved_at = NOW()
       WHERE product_id = ? AND type = 'OUT_OF_STOCK' AND is_resolved = 0`,
      [input.productId]
    );

    const existingLow = await db.queryOne<{ id: number }>(
      `SELECT id FROM notifications
       WHERE product_id = ? AND type = 'LOW_STOCK' AND is_resolved = 0
       LIMIT 1`,
      [input.productId]
    );

    if (!existingLow) {
      await db.execute(
        `INSERT INTO notifications (
          type, title, message, severity, product_id, entity_type, entity_id, target_role, created_by
        ) VALUES ('LOW_STOCK', ?, ?, 'WARNING', ?, 'PRODUCT', ?, 'ALL', ?)`,
        [
          `Low stock alert: ${input.productName}`,
          `${input.productName} has ${input.newQuantity} ${input.unit} remaining (minimum: ${input.minStockAlert}, target: ${input.requiredStock}).`,
          input.productId,
          String(input.productId),
          input.actorId,
        ]
      );
    }
    return;
  }

  await db.execute(
    `UPDATE notifications
     SET is_resolved = 1, resolved_at = NOW()
     WHERE product_id = ? AND type IN ('LOW_STOCK', 'OUT_OF_STOCK') AND is_resolved = 0`,
    [input.productId]
  );
}

export async function createNotification(
  db: DbClient,
  params: {
    type: string;
    title: string;
    message: string;
    severity?: 'INFO' | 'WARNING' | 'CRITICAL' | 'SUCCESS';
    productId?: number | null;
    entityType?: string | null;
    entityId?: string | number | null;
    targetRole?: 'ALL' | 'ADMIN' | 'STAFF';
    reminderDate?: string | null;
    createdBy?: number | null;
  }
): Promise<void> {
  await db.execute(
    `INSERT INTO notifications (
      type, title, message, severity, product_id, entity_type, entity_id, target_role, reminder_date, created_by
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      params.type,
      params.title,
      params.message,
      params.severity || 'INFO',
      params.productId ?? null,
      params.entityType ?? null,
      params.entityId != null ? String(params.entityId) : null,
      params.targetRole || 'ALL',
      params.reminderDate ?? null,
      params.createdBy ?? null,
    ]
  );
}
