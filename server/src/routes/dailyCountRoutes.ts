import { Router } from 'express';
import { z } from 'zod';
import { query, queryOne, withTransaction } from '../db/pool.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { validateBody } from '../middleware/validate.js';
import { logActivity } from '../services/auditService.js';
import { checkAndCreateDailyCountReminder } from '../services/dailyCountReminderService.js';
import { syncProductStockAlerts } from '../services/notificationService.js';
import { AppError, asyncHandler } from '../utils/errors.js';

const router = Router();

const saveCountSchema = z.object({
  items: z
    .array(
      z.object({
        productId: z.coerce.number().int().positive(),
        countedQuantity: z.coerce.number().int().min(0, 'Counted quantity cannot be negative').nullable(),
      })
    )
    .min(1, 'At least one product item is required'),
});

const submitCountSchema = z.object({
  items: z
    .array(
      z.object({
        productId: z.coerce.number().int().positive(),
        countedQuantity: z.coerce.number().int().min(0, 'Counted quantity cannot be negative'),
      })
    )
    .min(1, 'Count items cannot be empty'),
});

router.get(
  '/today',
  requireAuth,
  asyncHandler(async (req, res) => {
    await checkAndCreateDailyCountReminder();

    const todayRow = await queryOne<{ today_ymd: string }>(
      `SELECT DATE_FORMAT(CURDATE(), '%Y-%m-%d') AS today_ymd`
    );
    const todayYmd = todayRow!.today_ymd;

    const existingCount = await queryOne<Record<string, unknown>>(
      `SELECT dc.*, u.name AS counted_by_name, u.username AS counted_by_username
       FROM daily_counts dc
       JOIN users u ON u.id = dc.counted_by
       WHERE dc.count_date = ?`,
      [todayYmd]
    );

    const activeProducts = await query<{
      id: number;
      name: string;
      unit: string;
      stock_quantity: number;
      min_stock_alert: number;
    }>(
      `SELECT id, name, unit, stock_quantity, min_stock_alert
       FROM products
       WHERE is_active = 1
       ORDER BY name ASC`
    );

    let savedMap = new Map<
      number,
      { system_quantity: number; counted_quantity: number | null; difference: number }
    >();

    if (existingCount) {
      const savedItems = await query<{
        product_id: number;
        system_quantity: number;
        counted_quantity: number | null;
        difference: number;
      }>('SELECT product_id, system_quantity, counted_quantity, difference FROM daily_count_items WHERE count_id = ?', [
        existingCount.id,
      ]);
      savedMap = new Map(savedItems.map((i) => [Number(i.product_id), i]));
    }

    const items = activeProducts.map((p) => {
      const saved = savedMap.get(Number(p.id));
      const systemQty =
        existingCount && existingCount.status === 'SUBMITTED' && saved
          ? Number(saved.system_quantity)
          : Number(p.stock_quantity);
      const countedQty =
        saved && saved.counted_quantity !== null ? Number(saved.counted_quantity) : null;
      const difference = countedQty !== null ? countedQty - systemQty : 0;

      return {
        product_id: p.id,
        product_name: p.name,
        unit: p.unit,
        system_quantity: systemQty,
        counted_quantity: countedQty,
        difference,
      };
    });

    res.json({
      countDate: todayYmd,
      count: existingCount
        ? {
            id: existingCount.id,
            count_date: todayYmd,
            status: existingCount.status,
            counted_by: existingCount.counted_by,
            counted_by_name: existingCount.counted_by_name,
            submitted_at: existingCount.submitted_at,
            reopened_at: existingCount.reopened_at,
          }
        : null,
      items,
      canEdit:
        (!existingCount || existingCount.status === 'DRAFT') &&
        (!existingCount ||
          req.user!.role === 'ADMIN' ||
          Number(existingCount.counted_by) === req.user!.id),
    });
  })
);

router.post(
  '/today/draft',
  requireAuth,
  validateBody(saveCountSchema),
  asyncHandler(async (req, res) => {
    const data = req.body as z.infer<typeof saveCountSchema>;

    const saved = await withTransaction(async (db) => {
      const todayRow = await db.queryOne<{ today_ymd: string }>(
        `SELECT DATE_FORMAT(CURDATE(), '%Y-%m-%d') AS today_ymd`
      );
      const todayYmd = todayRow!.today_ymd;

      let count = await db.queryOne<Record<string, unknown>>(
        'SELECT * FROM daily_counts WHERE count_date = ? FOR UPDATE',
        [todayYmd]
      );

      if (count) {
        if (count.status === 'SUBMITTED') {
          throw new AppError(
            400,
            "Today's stock count is already submitted. Only Admin can reopen it."
          );
        }
        if (req.user!.role !== 'ADMIN' && Number(count.counted_by) !== req.user!.id) {
          throw new AppError(403, "Another user's draft count is already in progress for today.");
        }
      } else {
        const ins = await db.execute(
          `INSERT INTO daily_counts (count_date, status, counted_by) VALUES (?, 'DRAFT', ?)`,
          [todayYmd, req.user!.id]
        );
        count = (await db.queryOne<Record<string, unknown>>(
          'SELECT * FROM daily_counts WHERE id = ?',
          [ins.insertId]
        ))!;
      }

      const prodRows = await db.query<{ id: number; stock_quantity: number }>(
        'SELECT id, stock_quantity FROM products WHERE is_active = 1'
      );
      const stockMap = new Map(prodRows.map((p) => [Number(p.id), Number(p.stock_quantity)]));

      for (const item of data.items) {
        const sysQty = stockMap.get(item.productId);
        if (sysQty === undefined) continue;
        const counted = item.countedQuantity;
        const diff = counted !== null ? counted - sysQty : 0;

        await db.execute(
          `INSERT INTO daily_count_items (count_id, product_id, system_quantity, counted_quantity, difference)
           VALUES (?, ?, ?, ?, ?)
           ON DUPLICATE KEY UPDATE
             system_quantity = VALUES(system_quantity),
             counted_quantity = VALUES(counted_quantity),
             difference = VALUES(difference)`,
          [count.id, item.productId, sysQty, counted, diff]
        );
      }

      await logActivity(
        {
          userId: req.user!.id,
          username: req.user!.username,
          userRole: req.user!.role,
          actionType: 'DAILY_COUNT_DRAFT',
          description: `Saved daily stock count draft for ${todayYmd}`,
          entityType: 'DAILY_COUNT',
          entityId: Number(count.id),
          ipAddress: req.ip,
        },
        db
      );

      return count;
    });

    res.json({ count: saved, message: 'Draft saved' });
  })
);

router.post(
  '/today/submit',
  requireAuth,
  validateBody(submitCountSchema),
  asyncHandler(async (req, res) => {
    const data = req.body as z.infer<typeof submitCountSchema>;
    const itemMap = new Map(data.items.map((i) => [i.productId, i.countedQuantity]));

    const result = await withTransaction(async (db) => {
      const todayRow = await db.queryOne<{ today_ymd: string }>(
        `SELECT DATE_FORMAT(CURDATE(), '%Y-%m-%d') AS today_ymd`
      );
      const todayYmd = todayRow!.today_ymd;

      let count = await db.queryOne<Record<string, unknown>>(
        'SELECT * FROM daily_counts WHERE count_date = ? FOR UPDATE',
        [todayYmd]
      );

      if (count) {
        if (count.status === 'SUBMITTED') {
          throw new AppError(
            400,
            "Today's daily stock count has already been submitted. Only Admin can reopen it."
          );
        }
        if (req.user!.role !== 'ADMIN' && Number(count.counted_by) !== req.user!.id) {
          throw new AppError(403, "Another user's draft count is in progress for today.");
        }
      } else {
        const ins = await db.execute(
          `INSERT INTO daily_counts (count_date, status, counted_by) VALUES (?, 'DRAFT', ?)`,
          [todayYmd, req.user!.id]
        );
        count = (await db.queryOne<Record<string, unknown>>(
          'SELECT * FROM daily_counts WHERE id = ?',
          [ins.insertId]
        ))!;
      }

      const activeProducts = await db.query<{
        id: number;
        name: string;
        unit: string;
        stock_quantity: number;
        min_stock_alert: number;
        required_stock: number;
        is_active: number | boolean;
      }>(
        `SELECT id, name, unit, stock_quantity, min_stock_alert, required_stock, is_active
         FROM products
         WHERE is_active = 1
         ORDER BY id ASC
         FOR UPDATE`
      );

      if (activeProducts.length === 0) {
        throw new AppError(400, 'No active products to count');
      }

      for (const p of activeProducts) {
        if (!itemMap.has(Number(p.id))) {
          throw new AppError(400, `Missing counted quantity for product "${p.name}"`);
        }
      }

      let differencesCount = 0;

      for (const p of activeProducts) {
        const sysQty = Number(p.stock_quantity);
        const countedQty = itemMap.get(Number(p.id))!;
        const diff = countedQty - sysQty;

        await db.execute(
          `INSERT INTO daily_count_items (count_id, product_id, system_quantity, counted_quantity, difference)
           VALUES (?, ?, ?, ?, ?)
           ON DUPLICATE KEY UPDATE
             system_quantity = VALUES(system_quantity),
             counted_quantity = VALUES(counted_quantity),
             difference = VALUES(difference)`,
          [count.id, p.id, sysQty, countedQty, diff]
        );

        if (diff !== 0) {
          differencesCount++;
          await db.execute('UPDATE products SET stock_quantity = ?, updated_at = NOW() WHERE id = ?', [
            countedQty,
            p.id,
          ]);

          await db.execute(
            `INSERT INTO stock_movements (
              product_id, previous_quantity, quantity_changed, new_quantity,
              movement_type, reason, notes, user_id, user_role
            ) VALUES (?, ?, ?, ?, 'ADJUSTMENT', 'Daily count', ?, ?, ?)`,
            [
              p.id,
              sysQty,
              diff,
              countedQty,
              `Daily count (${todayYmd})`,
              req.user!.id,
              req.user!.role,
            ]
          );

          await syncProductStockAlerts(db, {
            productId: Number(p.id),
            productName: p.name,
            unit: p.unit,
            newQuantity: countedQty,
            minStockAlert: Number(p.min_stock_alert),
            requiredStock: Number(p.required_stock),
            isActive: Boolean(p.is_active),
            actorId: req.user!.id,
          });
        }
      }

      await db.execute(
        `UPDATE daily_counts
         SET status = 'SUBMITTED', counted_by = ?, submitted_at = NOW(), updated_at = NOW()
         WHERE id = ?`,
        [req.user!.id, count.id]
      );

      await db.execute(
        `UPDATE notifications
         SET is_resolved = 1, resolved_at = NOW()
         WHERE type = 'DAILY_COUNT_REMINDER' AND reminder_date = ? AND is_resolved = 0`,
        [todayYmd]
      );

      await logActivity(
        {
          userId: req.user!.id,
          username: req.user!.username,
          userRole: req.user!.role,
          actionType: 'DAILY_COUNT_SUBMITTED',
          description: `Submitted daily stock count for ${todayYmd} (${activeProducts.length} products, ${differencesCount} with differences)`,
          entityType: 'DAILY_COUNT',
          entityId: Number(count.id),
          metadata: { countDate: todayYmd, productsCounted: activeProducts.length, differencesCount },
          ipAddress: req.ip,
        },
        db
      );

      const finalCount = await db.queryOne('SELECT * FROM daily_counts WHERE id = ?', [count.id]);
      return { count: finalCount, differencesCount };
    });

    res.status(201).json(result);
  })
);

router.post(
  '/:id/reopen',
  requireAuth,
  requireRole('ADMIN'),
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) throw new AppError(400, 'Invalid count ID');

    const updated = await withTransaction(async (db) => {
      const existing = await db.queryOne<Record<string, unknown>>(
        'SELECT * FROM daily_counts WHERE id = ? FOR UPDATE',
        [id]
      );
      if (!existing) throw new AppError(404, 'Daily count not found');
      if (existing.status === 'DRAFT') {
        throw new AppError(400, 'This daily count is already in DRAFT status');
      }

      await db.execute(
        `UPDATE daily_counts
         SET status = 'DRAFT', reopened_by = ?, reopened_at = NOW(), updated_at = NOW()
         WHERE id = ?`,
        [req.user!.id, id]
      );

      await logActivity(
        {
          userId: req.user!.id,
          username: req.user!.username,
          userRole: req.user!.role,
          actionType: 'DAILY_COUNT_REOPENED',
          description: `Reopened daily stock count for ${String(existing.count_date).slice(0, 10)}`,
          entityType: 'DAILY_COUNT',
          entityId: id,
          ipAddress: req.ip,
        },
        db
      );

      return db.queryOne('SELECT * FROM daily_counts WHERE id = ?', [id]);
    });

    res.json({ count: updated });
  })
);

router.get(
  '/',
  requireAuth,
  asyncHandler(async (req, res) => {
    const conditions: string[] = [];
    const params: unknown[] = [];

    if (req.user!.role === 'STAFF') {
      params.push(req.user!.id);
      conditions.push('dc.counted_by = ?');
    }

    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    const counts = await query(
      `SELECT dc.id, DATE_FORMAT(dc.count_date, '%Y-%m-%d') AS count_date, dc.status,
              dc.counted_by, u.name AS counted_by_name, u.username AS counted_by_username,
              dc.submitted_at, dc.reopened_at, dc.created_at,
              (SELECT COUNT(*) FROM daily_count_items dci WHERE dci.count_id = dc.id AND dci.counted_quantity IS NOT NULL) AS products_counted,
              (SELECT COUNT(*) FROM daily_count_items dci WHERE dci.count_id = dc.id AND dci.difference <> 0) AS differences_count
       FROM daily_counts dc
       JOIN users u ON u.id = dc.counted_by
       ${where}
       ORDER BY dc.count_date DESC, dc.id DESC
       LIMIT 90`,
      params
    );

    res.json({ counts });
  })
);

router.get(
  '/:id',
  requireAuth,
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) throw new AppError(400, 'Invalid count ID');

    const count = await queryOne<Record<string, unknown>>(
      `SELECT dc.id, DATE_FORMAT(dc.count_date, '%Y-%m-%d') AS count_date, dc.status,
              dc.counted_by, u.name AS counted_by_name, u.username AS counted_by_username,
              dc.submitted_at, dc.reopened_at, dc.created_at
       FROM daily_counts dc
       JOIN users u ON u.id = dc.counted_by
       WHERE dc.id = ?`,
      [id]
    );
    if (!count) throw new AppError(404, 'Daily count not found');

    if (req.user!.role === 'STAFF' && Number(count.counted_by) !== req.user!.id) {
      throw new AppError(403, 'You can only view daily counts you created');
    }

    const items = await query(
      `SELECT dci.*, p.name AS product_name, p.unit
       FROM daily_count_items dci
       JOIN products p ON p.id = dci.product_id
       WHERE dci.count_id = ?
       ORDER BY ABS(dci.difference) DESC, p.name ASC`,
      [id]
    );

    res.json({ count, items });
  })
);

export default router;
