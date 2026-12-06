import { Router } from 'express';
import { query, queryOne } from '../db/pool.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { asyncHandler } from '../utils/errors.js';

const router = Router();

function formatShortDate(d: Date): string {
  return d.toLocaleDateString('en-US', { day: '2-digit', month: 'short' });
}

function formatMonthYear(d: Date): string {
  return d.toLocaleDateString('en-US', { month: 'short', year: '2-digit' });
}

function toYmd(d: Date): string {
  return d.toISOString().slice(0, 10);
}

router.get(
  '/admin',
  requireAuth,
  requireRole('ADMIN'),
  asyncHandler(async (_req, res) => {
    const [
      pSum,
      tSales,
      activeSalesmenRow,
      dailyRaw,
      weeklyRaw,
      monthlyRaw,
      bestSelling,
      lowStockList,
      recentMovements,
      recentActivities,
    ] = await Promise.all([
      queryOne<{
        total_products: number;
        total_stock_units: number;
        low_stock_count: number;
        out_of_stock_count: number;
        inventory_purchase_value: number;
        inventory_selling_value: number;
      }>(`
        SELECT
          COALESCE(SUM(CASE WHEN is_active = 1 THEN 1 ELSE 0 END), 0) AS total_products,
          COALESCE(SUM(CASE WHEN is_active = 1 THEN stock_quantity ELSE 0 END), 0) AS total_stock_units,
          COALESCE(SUM(CASE WHEN is_active = 1 AND stock_quantity > 0 AND stock_quantity <= min_stock_alert THEN 1 ELSE 0 END), 0) AS low_stock_count,
          COALESCE(SUM(CASE WHEN is_active = 1 AND stock_quantity = 0 THEN 1 ELSE 0 END), 0) AS out_of_stock_count,
          COALESCE(SUM(CASE WHEN is_active = 1 THEN stock_quantity * purchase_price ELSE 0 END), 0) AS inventory_purchase_value,
          COALESCE(SUM(CASE WHEN is_active = 1 THEN stock_quantity * selling_price ELSE 0 END), 0) AS inventory_selling_value
        FROM products
      `),
      queryOne<{
        today_sales_amount: number;
        today_transactions: number;
        today_gross_profit: number;
      }>(`
        SELECT
          COALESCE(SUM(total_amount), 0) AS today_sales_amount,
          COUNT(*) AS today_transactions,
          COALESCE(SUM(total_amount - total_cost), 0) AS today_gross_profit
        FROM sales
        WHERE DATE(created_at) = CURDATE()
      `),
      queryOne<{ active_salesmen: number }>(`
        SELECT COUNT(*) AS active_salesmen
        FROM users u
        JOIN roles r ON r.id = u.role_id
        WHERE r.name = 'SALESMAN' AND u.is_active = 1
      `),
      query<{ day_key: string; revenue: number; transactions: number }>(`
        SELECT DATE_FORMAT(created_at, '%Y-%m-%d') AS day_key,
               COALESCE(SUM(total_amount), 0) AS revenue,
               COUNT(*) AS transactions
        FROM sales
        WHERE created_at >= DATE_SUB(CURDATE(), INTERVAL 13 DAY)
        GROUP BY DATE_FORMAT(created_at, '%Y-%m-%d')
      `),
      query<{ week_start: string; revenue: number; transactions: number }>(`
        SELECT DATE_FORMAT(DATE_SUB(DATE(created_at), INTERVAL WEEKDAY(created_at) DAY), '%Y-%m-%d') AS week_start,
               COALESCE(SUM(total_amount), 0) AS revenue,
               COUNT(*) AS transactions
        FROM sales
        WHERE created_at >= DATE_SUB(CURDATE(), INTERVAL 60 DAY)
        GROUP BY week_start
      `),
      query<{ month_key: string; revenue: number; transactions: number }>(`
        SELECT DATE_FORMAT(created_at, '%Y-%m') AS month_key,
               COALESCE(SUM(total_amount), 0) AS revenue,
               COUNT(*) AS transactions
        FROM sales
        WHERE created_at >= DATE_SUB(DATE_FORMAT(CURDATE(), '%Y-%m-01'), INTERVAL 5 MONTH)
        GROUP BY DATE_FORMAT(created_at, '%Y-%m')
      `),
      query(`
        SELECT si.product_id, si.product_name, si.product_code,
               SUM(si.quantity - si.returned_quantity) AS units_sold,
               COALESCE(SUM(si.line_total), 0) AS total_revenue
        FROM sale_items si
        GROUP BY si.product_id, si.product_name, si.product_code
        HAVING SUM(si.quantity - si.returned_quantity) > 0
        ORDER BY units_sold DESC
        LIMIT 6
      `),
      query(`
        SELECT p.id, p.name, p.product_code, p.stock_quantity, p.min_stock_alert, p.unit, c.name AS category_name
        FROM products p
        JOIN categories c ON c.id = p.category_id
        WHERE p.is_active = 1 AND p.stock_quantity <= p.min_stock_alert
        ORDER BY p.stock_quantity ASC, p.name ASC
        LIMIT 10
      `),
      query(`
        SELECT sm.id, sm.product_id, p.name AS product_name, p.product_code,
               sm.previous_quantity, sm.quantity_changed, sm.new_quantity,
               sm.movement_type, sm.reason, sm.user_role, u.name AS user_name, sm.created_at
        FROM stock_movements sm
        JOIN products p ON p.id = sm.product_id
        JOIN users u ON u.id = sm.user_id
        ORDER BY sm.created_at DESC, sm.id DESC
        LIMIT 8
      `),
      query(`
        SELECT id, user_id, username, user_role, action_type, description, entity_type, entity_id, created_at
        FROM activity_logs
        ORDER BY created_at DESC, id DESC
        LIMIT 10
      `),
    ]);

    // Build continuous 14-day series
    const dailyMap = new Map(dailyRaw.map((r) => [r.day_key, r]));
    const dailyChart = [];
    const now = new Date();
    for (let i = 13; i >= 0; i--) {
      const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - i));
      const key = toYmd(d);
      const found = dailyMap.get(key);
      dailyChart.push({
        label: formatShortDate(d),
        date: key,
        revenue: Number(found?.revenue || 0),
        transactions: Number(found?.transactions || 0),
      });
    }

    // Build continuous 8-week series (Monday starts)
    const weeklyMap = new Map(weeklyRaw.map((r) => [r.week_start, r]));
    const weeklyChart = [];
    const utcDay = now.getUTCDay();
    const diffToMonday = utcDay === 0 ? 6 : utcDay - 1;
    const currentMonday = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - diffToMonday)
    );
    for (let w = 7; w >= 0; w--) {
      const d = new Date(currentMonday.getTime() - w * 7 * 86400000);
      const key = toYmd(d);
      const found = weeklyMap.get(key);
      weeklyChart.push({
        label: formatShortDate(d),
        revenue: Number(found?.revenue || 0),
        transactions: Number(found?.transactions || 0),
      });
    }

    // Build continuous 6-month series
    const monthlyMap = new Map(monthlyRaw.map((r) => [r.month_key, r]));
    const monthlyChart = [];
    for (let m = 5; m >= 0; m--) {
      const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - m, 1));
      const key = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
      const found = monthlyMap.get(key);
      monthlyChart.push({
        label: formatMonthYear(d),
        revenue: Number(found?.revenue || 0),
        transactions: Number(found?.transactions || 0),
      });
    }

    const invPurchaseVal = Number(pSum?.inventory_purchase_value || 0);
    const invSellingVal = Number(pSum?.inventory_selling_value || 0);
    const estGrossProfit = invSellingVal - invPurchaseVal;

    res.json({
      summary: {
        totalProducts: Number(pSum?.total_products || 0),
        totalStockUnits: Number(pSum?.total_stock_units || 0),
        todaySalesAmount: Number(tSales?.today_sales_amount || 0),
        todayTransactions: Number(tSales?.today_transactions || 0),
        todayGrossProfit: Number(tSales?.today_gross_profit || 0),
        lowStockCount: Number(pSum?.low_stock_count || 0),
        outOfStockCount: Number(pSum?.out_of_stock_count || 0),
        inventoryPurchaseValue: invPurchaseVal,
        inventorySellingValue: invSellingVal,
        estimatedInventoryGrossProfit: Math.round(estGrossProfit * 100) / 100,
        activeSalesmen: Number(activeSalesmenRow?.active_salesmen || 0),
      },
      charts: {
        daily: dailyChart,
        weekly: weeklyChart,
        monthly: monthlyChart,
        bestSelling,
      },
      lowStockOverview: lowStockList,
      recentStockMovements: recentMovements,
      recentActivities,
    });
  })
);

router.get(
  '/salesman',
  requireAuth,
  asyncHandler(async (req, res) => {
    const userId = req.user!.id;

    const [productsAvailable, todaySales, lowStockNotifs, recentActivities, recentSales] =
      await Promise.all([
        queryOne<{ available_products: number; alert_products: number }>(`
          SELECT
            COALESCE(SUM(CASE WHEN is_active = 1 AND stock_quantity > 0 THEN 1 ELSE 0 END), 0) AS available_products,
            COALESCE(SUM(CASE WHEN is_active = 1 AND stock_quantity <= min_stock_alert THEN 1 ELSE 0 END), 0) AS alert_products
          FROM products
        `),
        queryOne<{ today_sales_amount: number; today_bills_count: number }>(
          `SELECT
             COALESCE(SUM(total_amount), 0) AS today_sales_amount,
             COUNT(*) AS today_bills_count
           FROM sales
           WHERE salesman_id = ? AND DATE(created_at) = CURDATE()`,
          [userId]
        ),
        query<Record<string, unknown>>(
          `SELECT n.id, n.type, n.title, n.message, n.severity, n.created_at,
                  (CASE WHEN nr.user_id IS NOT NULL THEN 1 ELSE 0 END) AS is_read
           FROM notifications n
           LEFT JOIN notification_reads nr ON nr.notification_id = n.id AND nr.user_id = ?
           WHERE n.type IN ('LOW_STOCK', 'OUT_OF_STOCK') AND n.is_resolved = 0
           ORDER BY n.created_at DESC
           LIMIT 8`,
          [userId]
        ),
        query(
          `SELECT id, action_type, description, entity_type, entity_id, created_at
           FROM activity_logs
           WHERE user_id = ?
           ORDER BY created_at DESC, id DESC
           LIMIT 10`,
          [userId]
        ),
        query(
          `SELECT id, invoice_number, customer_name, total_amount, payment_method, status, created_at
           FROM sales
           WHERE salesman_id = ?
           ORDER BY created_at DESC
           LIMIT 6`,
          [userId]
        ),
      ]);

    res.json({
      summary: {
        availableProducts: Number(productsAvailable?.available_products || 0),
        alertProductsCount: Number(productsAvailable?.alert_products || 0),
        todaySalesAmount: Number(todaySales?.today_sales_amount || 0),
        todayBillsCount: Number(todaySales?.today_bills_count || 0),
      },
      lowStockNotifications: lowStockNotifs.map((n) => ({ ...n, is_read: Boolean(n.is_read) })),
      recentActivities,
      recentSales,
    });
  })
);

export default router;
