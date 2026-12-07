import { Router } from 'express';
import { query, queryOne } from '../db/pool.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { checkAndCreateDailyCountReminder } from '../services/dailyCountReminderService.js';
import { asyncHandler } from '../utils/errors.js';
import { fetchNeededList } from './neededListRoutes.js';

const router = Router();

router.get(
  '/admin',
  requireAuth,
  requireRole('ADMIN'),
  asyncHandler(async (_req, res) => {
    await checkAndCreateDailyCountReminder();

    const [
      pSum,
      todayMovementsAgg,
      todayCountRow,
      neededData,
      recentMovements,
      recentActivities,
    ] = await Promise.all([
      queryOne<{
        total_products: number;
        total_stock_units: number;
        low_stock_count: number;
        out_of_stock_count: number;
        total_stock_value: number;
      }>(`
        SELECT
          COALESCE(SUM(CASE WHEN is_active = 1 THEN 1 ELSE 0 END), 0) AS total_products,
          COALESCE(SUM(CASE WHEN is_active = 1 THEN stock_quantity ELSE 0 END), 0) AS total_stock_units,
          COALESCE(SUM(CASE WHEN is_active = 1 AND stock_quantity > 0 AND stock_quantity <= min_stock_alert THEN 1 ELSE 0 END), 0) AS low_stock_count,
          COALESCE(SUM(CASE WHEN is_active = 1 AND stock_quantity = 0 THEN 1 ELSE 0 END), 0) AS out_of_stock_count,
          COALESCE(SUM(CASE WHEN is_active = 1 THEN stock_quantity * selling_price ELSE 0 END), 0) AS total_stock_value
        FROM products
      `),
      queryOne<{
        in_units: number;
        in_count: number;
        out_units: number;
        out_count: number;
        adjust_units: number;
        adjust_count: number;
      }>(`
        SELECT
          COALESCE(SUM(CASE WHEN movement_type = 'STOCK_IN' THEN quantity_changed ELSE 0 END), 0) AS in_units,
          COALESCE(SUM(CASE WHEN movement_type = 'STOCK_IN' THEN 1 ELSE 0 END), 0) AS in_count,
          COALESCE(SUM(CASE WHEN movement_type = 'STOCK_OUT' THEN ABS(quantity_changed) ELSE 0 END), 0) AS out_units,
          COALESCE(SUM(CASE WHEN movement_type = 'STOCK_OUT' THEN 1 ELSE 0 END), 0) AS out_count,
          COALESCE(SUM(CASE WHEN movement_type = 'ADJUSTMENT' THEN ABS(quantity_changed) ELSE 0 END), 0) AS adjust_units,
          COALESCE(SUM(CASE WHEN movement_type = 'ADJUSTMENT' THEN 1 ELSE 0 END), 0) AS adjust_count
        FROM stock_movements
        WHERE DATE(created_at) = CURDATE()
      `),
      queryOne<{
        id: number;
        status: 'DRAFT' | 'SUBMITTED';
        counted_by_name: string;
        submitted_at: string | null;
      }>(`
        SELECT dc.id, dc.status, u.name AS counted_by_name, dc.submitted_at
        FROM daily_counts dc
        JOIN users u ON u.id = dc.counted_by
        WHERE dc.count_date = CURDATE()
        LIMIT 1
      `),
      fetchNeededList(),
      query(`
        SELECT sm.id, sm.product_id, p.name AS product_name, p.unit,
               sm.previous_quantity, sm.quantity_changed, sm.new_quantity,
               sm.movement_type, sm.reason, sm.supplier_name, sm.user_role, u.name AS user_name, sm.created_at
        FROM stock_movements sm
        JOIN products p ON p.id = sm.product_id
        JOIN users u ON u.id = sm.user_id
        ORDER BY sm.created_at DESC, sm.id DESC
        LIMIT 10
      `),
      query(`
        SELECT id, user_id, username, user_role, action_type, description, entity_type, entity_id, created_at
        FROM activity_logs
        ORDER BY created_at DESC, id DESC
        LIMIT 10
      `),
    ]);

    res.json({
      summary: {
        totalProducts: Number(pSum?.total_products || 0),
        totalStockUnits: Number(pSum?.total_stock_units || 0),
        lowStockCount: Number(pSum?.low_stock_count || 0),
        outOfStockCount: Number(pSum?.out_of_stock_count || 0),
        totalStockValue: Number(pSum?.total_stock_value || 0),
        todayInUnits: Number(todayMovementsAgg?.in_units || 0),
        todayInCount: Number(todayMovementsAgg?.in_count || 0),
        todayOutUnits: Number(todayMovementsAgg?.out_units || 0),
        todayOutCount: Number(todayMovementsAgg?.out_count || 0),
        todayAdjustUnits: Number(todayMovementsAgg?.adjust_units || 0),
        todayAdjustCount: Number(todayMovementsAgg?.adjust_count || 0),
        neededItemsCount: neededData.summary.totalItems,
        neededEstimatedCost: neededData.summary.grandTotalCost,
        todayCountStatus: todayCountRow?.status === 'SUBMITTED' ? 'DONE' : 'PENDING',
        todayCountDetail: todayCountRow || null,
      },
      neededPreview: neededData.items.slice(0, 8),
      recentStockMovements: recentMovements,
      recentActivities,
    });
  })
);

router.get(
  '/staff',
  requireAuth,
  asyncHandler(async (req, res) => {
    await checkAndCreateDailyCountReminder();
    const userId = req.user!.id;

    const [myUpdatesAgg, lowStockProducts, todayCountRow, recentMovements] = await Promise.all([
      queryOne<{
        total_today: number;
        in_count: number;
        out_count: number;
        adjust_count: number;
      }>(
        `SELECT
           COUNT(*) AS total_today,
           COALESCE(SUM(CASE WHEN movement_type = 'STOCK_IN' THEN 1 ELSE 0 END), 0) AS in_count,
           COALESCE(SUM(CASE WHEN movement_type = 'STOCK_OUT' THEN 1 ELSE 0 END), 0) AS out_count,
           COALESCE(SUM(CASE WHEN movement_type = 'ADJUSTMENT' THEN 1 ELSE 0 END), 0) AS adjust_count
         FROM stock_movements
         WHERE user_id = ? AND DATE(created_at) = CURDATE()`,
        [userId]
      ),
      query(`
        SELECT id, name, unit, stock_quantity, min_stock_alert, required_stock
        FROM products
        WHERE is_active = 1 AND stock_quantity <= min_stock_alert
        ORDER BY stock_quantity ASC, name ASC
        LIMIT 10
      `),
      queryOne<{ status: 'DRAFT' | 'SUBMITTED'; submitted_at: string | null }>(
        `SELECT status, submitted_at FROM daily_counts WHERE count_date = CURDATE() LIMIT 1`
      ),
      query(
        `SELECT sm.id, sm.product_id, p.name AS product_name, p.unit,
                sm.previous_quantity, sm.quantity_changed, sm.new_quantity,
                sm.movement_type, sm.reason, sm.supplier_name, sm.created_at
         FROM stock_movements sm
         JOIN products p ON p.id = sm.product_id
         WHERE sm.user_id = ?
         ORDER BY sm.created_at DESC, sm.id DESC
         LIMIT 10`,
        [userId]
      ),
    ]);

    res.json({
      summary: {
        myUpdatesToday: Number(myUpdatesAgg?.total_today || 0),
        myInToday: Number(myUpdatesAgg?.in_count || 0),
        myOutToday: Number(myUpdatesAgg?.out_count || 0),
        myAdjustToday: Number(myUpdatesAgg?.adjust_count || 0),
        lowStockCount: lowStockProducts.length,
        todayCountStatus: todayCountRow?.status === 'SUBMITTED' ? 'DONE' : 'PENDING',
        todayCountRawStatus: todayCountRow?.status || null,
      },
      lowStockItems: lowStockProducts,
      recentMovements,
    });
  })
);

export default router;
