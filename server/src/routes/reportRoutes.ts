import { Router } from 'express';
import ExcelJS from 'exceljs';
import PDFDocument from 'pdfkit';
import { z } from 'zod';
import { execute, query, queryOne } from '../db/pool.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { validateBody } from '../middleware/validate.js';
import { logActivity } from '../services/auditService.js';
import { AppError, asyncHandler } from '../utils/errors.js';

const router = Router();
router.use(requireAuth, requireRole('ADMIN'));

function buildDateFilter(column: string, fromDate?: string, toDate?: string) {
  const conditions: string[] = [];
  const params: unknown[] = [];

  if (fromDate) {
    params.push(fromDate);
    conditions.push(`${column} >= CAST(? AS DATE)`);
  }
  if (toDate) {
    params.push(toDate);
    conditions.push(`${column} < DATE_ADD(CAST(? AS DATE), INTERVAL 1 DAY)`);
  }

  return {
    clause: conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '',
    params,
  };
}

router.get(
  '/sales',
  asyncHandler(async (req, res) => {
    const fromDate = typeof req.query.fromDate === 'string' ? req.query.fromDate : undefined;
    const toDate = typeof req.query.toDate === 'string' ? req.query.toDate : undefined;
    const period = typeof req.query.period === 'string' ? req.query.period : 'daily';

    const { clause, params } = buildDateFilter('s.created_at', fromDate, toDate);

    const groupExpr =
      period === 'monthly'
        ? "DATE_FORMAT(s.created_at, '%Y-%m')"
        : period === 'weekly'
          ? "DATE_FORMAT(DATE_SUB(DATE(s.created_at), INTERVAL WEEKDAY(s.created_at) DAY), '%Y-%m-%d')"
          : "DATE_FORMAT(s.created_at, '%Y-%m-%d')";

    const [trend, byProduct, bySalesman, byPaymentMethod, totals] = await Promise.all([
      query(
        `SELECT ${groupExpr} AS period_label,
                COUNT(*) AS transactions,
                COALESCE(SUM(s.total_amount), 0) AS revenue,
                COALESCE(SUM(s.discount_amount), 0) AS discounts
         FROM sales s
         ${clause}
         GROUP BY period_label
         ORDER BY period_label ASC`,
        params
      ),
      query(
        `SELECT si.product_id, si.product_name, si.product_code,
                SUM(si.quantity - si.returned_quantity) AS net_quantity,
                COALESCE(SUM(si.line_total), 0) AS gross_sales
         FROM sale_items si
         JOIN sales s ON s.id = si.sale_id
         ${clause}
         GROUP BY si.product_id, si.product_name, si.product_code
         ORDER BY gross_sales DESC
         LIMIT 50`,
        params
      ),
      query(
        `SELECT u.id AS salesman_id, u.name AS salesman_name, u.username,
                COUNT(s.id) AS transactions,
                COALESCE(SUM(s.total_amount), 0) AS revenue
         FROM sales s
         JOIN users u ON u.id = s.salesman_id
         ${clause}
         GROUP BY u.id, u.name, u.username
         ORDER BY revenue DESC`,
        params
      ),
      query(
        `SELECT s.payment_method,
                COUNT(*) AS transactions,
                COALESCE(SUM(s.total_amount), 0) AS revenue
         FROM sales s
         ${clause}
         GROUP BY s.payment_method`,
        params
      ),
      queryOne(
        `SELECT COUNT(*) AS total_transactions,
                COALESCE(SUM(s.subtotal), 0) AS gross_subtotal,
                COALESCE(SUM(s.discount_amount), 0) AS total_discounts,
                COALESCE(SUM(s.tax_amount), 0) AS total_tax,
                COALESCE(SUM(s.total_amount), 0) AS total_revenue
         FROM sales s
         ${clause}`,
        params
      ),
    ]);

    res.json({
      totals,
      trend,
      byProduct,
      bySalesman,
      byPaymentMethod,
    });
  })
);

router.get(
  '/inventory',
  asyncHandler(async (_req, res) => {
    const [products, damagedAndMissing, valuation] = await Promise.all([
      query<Record<string, unknown>>(`
        SELECT p.id, p.name, p.product_code, c.name AS category_name, p.unit,
               p.stock_quantity, p.min_stock_alert, p.purchase_price, p.selling_price,
               (p.stock_quantity * p.purchase_price) AS stock_cost_value,
               (p.stock_quantity * p.selling_price) AS stock_retail_value,
               p.is_active,
               CASE
                 WHEN p.stock_quantity = 0 THEN 'OUT_OF_STOCK'
                 WHEN p.stock_quantity <= p.min_stock_alert THEN 'LOW_STOCK'
                 ELSE 'IN_STOCK'
               END AS stock_status
        FROM products p
        JOIN categories c ON c.id = p.category_id
        ORDER BY p.stock_quantity ASC, p.name ASC
      `),
      query(`
        SELECT sm.id, p.name AS product_name, p.product_code, sm.quantity_changed,
               sm.reason, sm.notes, u.name AS reported_by, sm.created_at
        FROM stock_movements sm
        JOIN products p ON p.id = sm.product_id
        JOIN users u ON u.id = sm.user_id
        WHERE sm.reason IN ('Damaged items', 'Missing items')
           OR LOWER(sm.reason) LIKE '%damag%'
           OR LOWER(sm.reason) LIKE '%miss%'
        ORDER BY sm.created_at DESC
        LIMIT 50
      `),
      queryOne(`
        SELECT
          COALESCE(SUM(CASE WHEN is_active = 1 THEN 1 ELSE 0 END), 0) AS active_products,
          COALESCE(SUM(CASE WHEN is_active = 1 AND stock_quantity = 0 THEN 1 ELSE 0 END), 0) AS out_of_stock_count,
          COALESCE(SUM(CASE WHEN is_active = 1 AND stock_quantity > 0 AND stock_quantity <= min_stock_alert THEN 1 ELSE 0 END), 0) AS low_stock_count,
          COALESCE(SUM(CASE WHEN is_active = 1 THEN stock_quantity ELSE 0 END), 0) AS total_units,
          COALESCE(SUM(CASE WHEN is_active = 1 THEN stock_quantity * purchase_price ELSE 0 END), 0) AS total_cost_valuation,
          COALESCE(SUM(CASE WHEN is_active = 1 THEN stock_quantity * selling_price ELSE 0 END), 0) AS total_retail_valuation
        FROM products
      `),
    ]);

    res.json({
      valuation,
      products: products.map((p) => ({ ...p, is_active: Boolean(p.is_active) })),
      damagedAndMissing,
    });
  })
);

router.get(
  '/financial',
  asyncHandler(async (req, res) => {
    const fromDate = typeof req.query.fromDate === 'string' ? req.query.fromDate : undefined;
    const toDate = typeof req.query.toDate === 'string' ? req.query.toDate : undefined;

    const salesFilter = buildDateFilter('s.created_at', fromDate, toDate);
    const returnsFilter = buildDateFilter('r.created_at', fromDate, toDate);
    const expensesFilter = buildDateFilter('e.expense_date', fromDate, toDate);

    const [sRow, returnsAgg, returnedCostAgg, expensesAgg, expenses] = await Promise.all([
      queryOne<{
        gross_sales: number;
        total_discounts: number;
        total_tax: number;
        total_sales_revenue: number;
        gross_cogs: number;
      }>(
        `SELECT
           COALESCE(SUM(s.subtotal), 0) AS gross_sales,
           COALESCE(SUM(s.discount_amount), 0) AS total_discounts,
           COALESCE(SUM(s.tax_amount), 0) AS total_tax,
           COALESCE(SUM(s.total_amount), 0) AS total_sales_revenue,
           COALESCE(SUM(s.total_cost), 0) AS gross_cogs
         FROM sales s
         ${salesFilter.clause}`,
        salesFilter.params
      ),
      queryOne<{ total_returns: number }>(
        `SELECT COALESCE(SUM(r.total_refund_amount), 0) AS total_returns
         FROM returns r
         ${returnsFilter.clause}`,
        returnsFilter.params
      ),
      queryOne<{ restocked_cogs: number }>(
        `SELECT COALESCE(SUM(CASE WHEN ri.restocked = 1 THEN ri.quantity * si.unit_cost ELSE 0 END), 0) AS restocked_cogs
         FROM return_items ri
         JOIN returns r ON r.id = ri.return_id
         JOIN sale_items si ON si.id = ri.sale_item_id
         ${returnsFilter.clause}`,
        returnsFilter.params
      ),
      queryOne<{ total_expenses: number }>(
        `SELECT COALESCE(SUM(e.amount), 0) AS total_expenses
         FROM expenses e
         ${expensesFilter.clause}`,
        expensesFilter.params
      ),
      query(
        `SELECT e.*, u.name AS created_by_name
         FROM expenses e
         JOIN users u ON u.id = e.created_by
         ${expensesFilter.clause}
         ORDER BY e.expense_date DESC, e.id DESC
         LIMIT 50`,
        expensesFilter.params
      ),
    ]);

    const totalSalesRevenue = Number(sRow?.total_sales_revenue || 0);
    const totalReturns = Number(returnsAgg?.total_returns || 0);
    const netRevenue = Math.round((totalSalesRevenue - totalReturns) * 100) / 100;

    const grossCogs = Number(sRow?.gross_cogs || 0);
    const restockedCogs = Number(returnedCostAgg?.restocked_cogs || 0);
    const netCogs = Math.max(0, Math.round((grossCogs - restockedCogs) * 100) / 100);

    const taxCollected = Number(sRow?.total_tax || 0);
    const grossProfit = Math.round((netRevenue - taxCollected - netCogs) * 100) / 100;
    const totalExpenses = Number(expensesAgg?.total_expenses || 0);
    const netProfit = Math.round((grossProfit - totalExpenses) * 100) / 100;

    res.json({
      financial: {
        grossSales: Number(sRow?.gross_sales || 0),
        discounts: Number(sRow?.total_discounts || 0),
        taxCollected,
        totalSalesRevenue,
        returns: totalReturns,
        netRevenue,
        costOfGoodsSold: netCogs,
        grossProfit,
        expenses: totalExpenses,
        netProfitEstimation: netProfit,
      },
      expenses,
    });
  })
);

const expenseSchema = z.object({
  title: z.string().trim().min(2, 'Expense title is required').max(180),
  category: z.string().trim().min(2).max(80).default('General'),
  amount: z.coerce.number().positive('Amount must be greater than 0'),
  expenseDate: z.string().optional(),
  notes: z.string().trim().max(500).optional().nullable(),
});

router.post(
  '/expenses',
  validateBody(expenseSchema),
  asyncHandler(async (req, res) => {
    const data = req.body as z.infer<typeof expenseSchema>;
    const insertRes = await execute(
      `INSERT INTO expenses (title, category, amount, expense_date, notes, created_by)
       VALUES (?, ?, ?, COALESCE(CAST(? AS DATE), CURDATE()), ?, ?)`,
      [data.title, data.category, data.amount, data.expenseDate || null, data.notes || null, req.user!.id]
    );
    const expense = await queryOne('SELECT * FROM expenses WHERE id = ?', [insertRes.insertId]);

    await logActivity({
      userId: req.user!.id,
      username: req.user!.username,
      userRole: req.user!.role,
      actionType: 'EXPENSE_ADDED',
      description: `Recorded shop expense "${data.title}" (${data.amount.toFixed(2)})`,
      entityType: 'EXPENSE',
      entityId: insertRes.insertId,
      ipAddress: req.ip,
    });

    res.status(201).json({ expense });
  })
);

router.delete(
  '/expenses/:id',
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) throw new AppError(400, 'Invalid expense ID');

    const existing = await queryOne('SELECT id FROM expenses WHERE id = ?', [id]);
    if (!existing) throw new AppError(404, 'Expense not found');

    await execute('DELETE FROM expenses WHERE id = ?', [id]);
    res.json({ message: 'Expense removed' });
  })
);

router.get(
  '/export',
  asyncHandler(async (req, res) => {
    const reportType = typeof req.query.type === 'string' ? req.query.type : 'sales';
    const format = typeof req.query.format === 'string' ? req.query.format : 'csv';
    const fromDate = typeof req.query.fromDate === 'string' ? req.query.fromDate : undefined;
    const toDate = typeof req.query.toDate === 'string' ? req.query.toDate : undefined;

    let headers: string[] = [];
    let rows: Array<Array<string | number>> = [];
    let title = 'AL QASR Report';

    if (reportType === 'inventory') {
      title = 'AL QASR Inventory Valuation Report';
      headers = [
        'Code',
        'Product Name',
        'Category',
        'Stock',
        'Min Alert',
        'Purchase Price',
        'Selling Price',
        'Cost Value',
        'Retail Value',
        'Status',
      ];
      const r = await query<Record<string, unknown>>(`
        SELECT p.product_code, p.name, c.name AS category_name, p.stock_quantity, p.min_stock_alert,
               p.purchase_price, p.selling_price,
               (p.stock_quantity * p.purchase_price) AS cost_val,
               (p.stock_quantity * p.selling_price) AS retail_val,
               CASE WHEN p.stock_quantity = 0 THEN 'Out of Stock'
                    WHEN p.stock_quantity <= p.min_stock_alert THEN 'Low Stock'
                    ELSE 'In Stock' END AS status
        FROM products p JOIN categories c ON c.id = p.category_id
        ORDER BY p.name ASC
      `);
      rows = r.map((x) => [
        String(x.product_code),
        String(x.name),
        String(x.category_name),
        Number(x.stock_quantity),
        Number(x.min_stock_alert),
        Number(x.purchase_price).toFixed(2),
        Number(x.selling_price).toFixed(2),
        Number(x.cost_val).toFixed(2),
        Number(x.retail_val).toFixed(2),
        String(x.status),
      ]);
    } else if (reportType === 'financial') {
      title = 'AL QASR Financial Summary Report';
      const salesFilter = buildDateFilter('s.created_at', fromDate, toDate);
      const returnsFilter = buildDateFilter('r.created_at', fromDate, toDate);
      const expensesFilter = buildDateFilter('e.expense_date', fromDate, toDate);
      const sAgg = await queryOne<Record<string, number>>(
        `SELECT COALESCE(SUM(subtotal),0) AS gross, COALESCE(SUM(discount_amount),0) AS disc,
                COALESCE(SUM(tax_amount),0) AS tax, COALESCE(SUM(total_amount),0) AS rev,
                COALESCE(SUM(total_cost),0) AS cogs
         FROM sales s ${salesFilter.clause}`,
        salesFilter.params
      );
      const rAgg = await queryOne<{ ret: number }>(
        `SELECT COALESCE(SUM(total_refund_amount),0) AS ret FROM returns r ${returnsFilter.clause}`,
        returnsFilter.params
      );
      const eAgg = await queryOne<{ exp: number }>(
        `SELECT COALESCE(SUM(amount),0) AS exp FROM expenses e ${expensesFilter.clause}`,
        expensesFilter.params
      );
      const rev = Number(sAgg?.rev || 0);
      const ret = Number(rAgg?.ret || 0);
      const netRev = rev - ret;
      const cogs = Number(sAgg?.cogs || 0);
      const tax = Number(sAgg?.tax || 0);
      const grossProfit = netRev - tax - cogs;
      const exp = Number(eAgg?.exp || 0);
      const netProfit = grossProfit - exp;

      headers = ['Metric', 'Amount'];
      rows = [
        ['Gross Sales', Number(sAgg?.gross || 0).toFixed(2)],
        ['Discounts Given', Number(sAgg?.disc || 0).toFixed(2)],
        ['Tax Collected', tax.toFixed(2)],
        ['Total Sales Revenue', rev.toFixed(2)],
        ['Sales Returns & Refunds', ret.toFixed(2)],
        ['Net Revenue', netRev.toFixed(2)],
        ['Cost of Goods Sold (COGS)', cogs.toFixed(2)],
        ['Gross Profit', grossProfit.toFixed(2)],
        ['Operating Expenses', exp.toFixed(2)],
        ['Estimated Net Profit', netProfit.toFixed(2)],
      ];
    } else {
      title = 'AL QASR Sales Report';
      const { clause, params } = buildDateFilter('s.created_at', fromDate, toDate);
      headers = [
        'Invoice #',
        'Date',
        'Salesman',
        'Customer',
        'Payment',
        'Subtotal',
        'Discount',
        'Total',
        'Status',
      ];
      const r = await query<Record<string, unknown>>(
        `SELECT s.invoice_number, DATE_FORMAT(s.created_at, '%Y-%m-%d %H:%i') AS dt,
                u.name AS salesman_name, COALESCE(s.customer_name, 'Walk-in') AS customer_name,
                s.payment_method, s.subtotal, s.discount_amount, s.total_amount, s.status
         FROM sales s JOIN users u ON u.id = s.salesman_id
         ${clause}
         ORDER BY s.created_at DESC`,
        params
      );
      rows = r.map((x) => [
        String(x.invoice_number),
        String(x.dt),
        String(x.salesman_name),
        String(x.customer_name),
        String(x.payment_method),
        Number(x.subtotal).toFixed(2),
        Number(x.discount_amount).toFixed(2),
        Number(x.total_amount).toFixed(2),
        String(x.status),
      ]);
    }

    await logActivity({
      userId: req.user!.id,
      username: req.user!.username,
      userRole: req.user!.role,
      actionType: 'REPORT_EXPORTED',
      description: `Exported ${reportType} report as ${format.toUpperCase()}`,
      entityType: 'REPORT',
      ipAddress: req.ip,
    });

    if (format === 'xlsx') {
      const workbook = new ExcelJS.Workbook();
      const sheet = workbook.addWorksheet(title.slice(0, 31));
      sheet.addRow([title]);
      sheet.addRow([`Generated: ${new Date().toLocaleString()}`]);
      sheet.addRow([]);
      const headerRow = sheet.addRow(headers);
      headerRow.font = { bold: true };
      rows.forEach((r) => sheet.addRow(r));
      sheet.columns.forEach((col) => {
        col.width = 18;
      });
      res.setHeader(
        'Content-Type',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      );
      res.setHeader('Content-Disposition', `attachment; filename="al-qasr-${reportType}-report.xlsx"`);
      await workbook.xlsx.write(res);
      res.end();
      return;
    }

    if (format === 'pdf') {
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="al-qasr-${reportType}-report.pdf"`);
      const doc = new PDFDocument({
        margin: 36,
        size: 'A4',
        layout: headers.length > 6 ? 'landscape' : 'portrait',
      });
      doc.pipe(res);

      doc.fillColor('#172554').fontSize(18).font('Helvetica-Bold').text(title);
      doc
        .fillColor('#64748B')
        .fontSize(9)
        .font('Helvetica')
        .text(`Generated: ${new Date().toLocaleString()}`);
      doc.moveDown(1);

      const pageWidth = doc.page.width - 72;
      const colWidth = pageWidth / headers.length;
      let y = doc.y;

      doc.rect(36, y, pageWidth, 20).fill('#172554');
      doc.fillColor('#FFFFFF').fontSize(8).font('Helvetica-Bold');
      headers.forEach((h, i) => {
        doc.text(h, 40 + i * colWidth, y + 6, { width: colWidth - 6, ellipsis: true });
      });
      y += 24;

      doc.font('Helvetica').fillColor('#0F172A').fontSize(8);
      for (const row of rows) {
        if (y > doc.page.height - 50) {
          doc.addPage();
          y = 40;
        }
        row.forEach((cell, i) => {
          doc.text(String(cell), 40 + i * colWidth, y, { width: colWidth - 6, ellipsis: true });
        });
        y += 18;
      }

      doc.end();
      return;
    }

    const escapeCsv = (val: string | number) => {
      const s = String(val);
      return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const csvLines = [headers.map(escapeCsv).join(','), ...rows.map((r) => r.map(escapeCsv).join(','))];
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="al-qasr-${reportType}-report.csv"`);
    res.send(csvLines.join('\n'));
  })
);

export default router;
