import { Router } from 'express';
import ExcelJS from 'exceljs';
import PDFDocument from 'pdfkit';
import { query, queryOne } from '../db/pool.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { asyncHandler } from '../utils/errors.js';
import { fetchNeededList } from './neededListRoutes.js';

const router = Router();
router.use(requireAuth, requireRole('ADMIN'));

function buildMovementFilters(req: {
  query: Record<string, unknown>;
}) {
  const fromDate = typeof req.query.fromDate === 'string' ? req.query.fromDate : undefined;
  const toDate = typeof req.query.toDate === 'string' ? req.query.toDate : undefined;
  const productId = req.query.productId ? Number(req.query.productId) : null;
  const userId = req.query.userId ? Number(req.query.userId) : null;

  const conditions: string[] = [];
  const params: unknown[] = [];

  if (fromDate) {
    params.push(fromDate);
    conditions.push('sm.created_at >= CAST(? AS DATE)');
  }
  if (toDate) {
    params.push(toDate);
    conditions.push('sm.created_at < DATE_ADD(CAST(? AS DATE), INTERVAL 1 DAY)');
  }
  if (productId && Number.isInteger(productId)) {
    params.push(productId);
    conditions.push('sm.product_id = ?');
  }
  if (userId && Number.isInteger(userId)) {
    params.push(userId);
    conditions.push('sm.user_id = ?');
  }

  return {
    clause: conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '',
    andClause: conditions.length > 0 ? `AND ${conditions.join(' AND ')}` : '',
    params,
  };
}

router.get(
  '/stock-status',
  asyncHandler(async (_req, res) => {
    const [products, valuation] = await Promise.all([
      query<Record<string, unknown>>(`
        SELECT id, name, unit, selling_price, stock_quantity, min_stock_alert, required_stock,
               (stock_quantity * selling_price) AS stock_value,
               is_active,
               CASE
                 WHEN stock_quantity = 0 THEN 'OUT_OF_STOCK'
                 WHEN stock_quantity <= min_stock_alert THEN 'LOW_STOCK'
                 ELSE 'IN_STOCK'
               END AS stock_status
        FROM products
        ORDER BY stock_quantity ASC, name ASC
      `),
      queryOne(`
        SELECT
          COALESCE(SUM(CASE WHEN is_active = 1 THEN 1 ELSE 0 END), 0) AS active_products,
          COALESCE(SUM(CASE WHEN is_active = 1 AND stock_quantity = 0 THEN 1 ELSE 0 END), 0) AS out_of_stock_count,
          COALESCE(SUM(CASE WHEN is_active = 1 AND stock_quantity > 0 AND stock_quantity <= min_stock_alert THEN 1 ELSE 0 END), 0) AS low_stock_count,
          COALESCE(SUM(CASE WHEN is_active = 1 THEN stock_quantity ELSE 0 END), 0) AS total_units,
          COALESCE(SUM(CASE WHEN is_active = 1 THEN stock_quantity * selling_price ELSE 0 END), 0) AS total_stock_value
        FROM products
      `),
    ]);

    res.json({
      valuation,
      products: products.map((p) => ({ ...p, is_active: Boolean(p.is_active) })),
    });
  })
);

router.get(
  '/needed',
  asyncHandler(async (req, res) => {
    const search = typeof req.query.search === 'string' ? req.query.search : '';
    const data = await fetchNeededList(search);
    res.json(data);
  })
);

router.get(
  '/movements',
  asyncHandler(async (req, res) => {
    const { clause, params } = buildMovementFilters(req);
    const movements = await query(
      `SELECT sm.id, sm.product_id, p.name AS product_name, p.unit,
              sm.previous_quantity, sm.quantity_changed, sm.new_quantity,
              sm.movement_type, sm.reason, sm.supplier_name, sm.notes,
              u.name AS user_name, sm.user_role, sm.created_at
       FROM stock_movements sm
       JOIN products p ON p.id = sm.product_id
       JOIN users u ON u.id = sm.user_id
       ${clause}
       ORDER BY sm.created_at DESC, sm.id DESC
       LIMIT 300`,
      params
    );
    res.json({ movements });
  })
);

router.get(
  '/damaged-missing',
  asyncHandler(async (req, res) => {
    const { andClause, params } = buildMovementFilters(req);
    const rows = await query(
      `SELECT sm.id, sm.product_id, p.name AS product_name, p.unit, p.selling_price,
              sm.previous_quantity, sm.quantity_changed, sm.new_quantity,
              (ABS(sm.quantity_changed) * p.selling_price) AS estimated_value,
              sm.reason, sm.notes, u.name AS reported_by, sm.user_role, sm.created_at
       FROM stock_movements sm
       JOIN products p ON p.id = sm.product_id
       JOIN users u ON u.id = sm.user_id
       WHERE sm.movement_type = 'ADJUSTMENT'
         AND sm.reason IN ('Damaged items', 'Missing items')
         ${andClause}
       ORDER BY sm.created_at DESC, sm.id DESC
       LIMIT 300`,
      params
    );
    res.json({ items: rows });
  })
);

router.get(
  '/daily-counts',
  asyncHandler(async (req, res) => {
    const countDate = typeof req.query.countDate === 'string' ? req.query.countDate : '';
    const conditions: string[] = [];
    const params: unknown[] = [];

    if (countDate) {
      params.push(countDate);
      conditions.push('dc.count_date = CAST(? AS DATE)');
    }
    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    const items = await query(
      `SELECT DATE_FORMAT(dc.count_date, '%Y-%m-%d') AS count_date, dc.status,
              u.name AS counted_by_name, p.name AS product_name, p.unit,
              dci.system_quantity, dci.counted_quantity, dci.difference
       FROM daily_count_items dci
       JOIN daily_counts dc ON dc.id = dci.count_id
       JOIN users u ON u.id = dc.counted_by
       JOIN products p ON p.id = dci.product_id
       ${where}
       ORDER BY dc.count_date DESC, ABS(dci.difference) DESC, p.name ASC
       LIMIT 400`,
      params
    );

    res.json({ items });
  })
);

router.get(
  '/export',
  asyncHandler(async (req, res) => {
    const reportType = typeof req.query.type === 'string' ? req.query.type : 'stock-status';
    const format = typeof req.query.format === 'string' ? req.query.format : 'csv';

    let headers: string[] = [];
    let rows: Array<Array<string | number>> = [];
    let title = 'AL QASR Report';

    if (reportType === 'needed') {
      title = 'AL QASR Needed Stock Report';
      const { items } = await fetchNeededList();
      headers = ['Product', 'Unit', 'Current', 'Min', 'Required', 'Qty to Buy', 'Selling Price', 'Est. Cost'];
      rows = items.map((x) => [
        x.name,
        x.unit,
        x.stock_quantity,
        x.min_stock_alert,
        x.required_stock,
        x.quantity_to_buy,
        Number(x.selling_price).toFixed(2),
        Number(x.estimated_cost).toFixed(2),
      ]);
    } else if (reportType === 'movements') {
      title = 'AL QASR Stock Movements Report';
      const { clause, params } = buildMovementFilters(req);
      const r = await query<Record<string, unknown>>(
        `SELECT DATE_FORMAT(sm.created_at, '%Y-%m-%d %H:%i') AS dt, p.name AS product_name,
                sm.movement_type, sm.previous_quantity, sm.quantity_changed, sm.new_quantity,
                sm.reason, COALESCE(sm.supplier_name, '') AS supplier_name, u.name AS user_name
         FROM stock_movements sm
         JOIN products p ON p.id = sm.product_id
         JOIN users u ON u.id = sm.user_id
         ${clause}
         ORDER BY sm.created_at DESC LIMIT 500`,
        params
      );
      headers = ['Date & Time', 'Product', 'Type', 'Before', 'Change', 'After', 'Reason', 'Supplier', 'User'];
      rows = r.map((x) => [
        String(x.dt),
        String(x.product_name),
        String(x.movement_type),
        Number(x.previous_quantity),
        Number(x.quantity_changed),
        Number(x.new_quantity),
        String(x.reason || ''),
        String(x.supplier_name || ''),
        String(x.user_name),
      ]);
    } else if (reportType === 'damaged-missing') {
      title = 'AL QASR Damaged & Missing Stock Report';
      const { andClause, params } = buildMovementFilters(req);
      const r = await query<Record<string, unknown>>(
        `SELECT DATE_FORMAT(sm.created_at, '%Y-%m-%d %H:%i') AS dt, p.name AS product_name,
                sm.previous_quantity, sm.quantity_changed, sm.new_quantity,
                sm.reason, COALESCE(sm.notes, '') AS notes, u.name AS user_name
         FROM stock_movements sm
         JOIN products p ON p.id = sm.product_id
         JOIN users u ON u.id = sm.user_id
         WHERE sm.movement_type = 'ADJUSTMENT'
           AND sm.reason IN ('Damaged items', 'Missing items')
           ${andClause}
         ORDER BY sm.created_at DESC LIMIT 500`,
        params
      );
      headers = ['Date & Time', 'Product', 'Before', 'Change', 'After', 'Reason', 'Notes', 'Reported By'];
      rows = r.map((x) => [
        String(x.dt),
        String(x.product_name),
        Number(x.previous_quantity),
        Number(x.quantity_changed),
        Number(x.new_quantity),
        String(x.reason),
        String(x.notes || ''),
        String(x.user_name),
      ]);
    } else if (reportType === 'daily-counts') {
      title = 'AL QASR Daily Count Differences Report';
      const countDate = typeof req.query.countDate === 'string' ? req.query.countDate : '';
      const params: unknown[] = [];
      const where = countDate ? (params.push(countDate), 'WHERE dc.count_date = CAST(? AS DATE)') : '';
      const r = await query<Record<string, unknown>>(
        `SELECT DATE_FORMAT(dc.count_date, '%Y-%m-%d') AS count_date, dc.status,
                u.name AS counted_by, p.name AS product_name,
                dci.system_quantity, dci.counted_quantity, dci.difference
         FROM daily_count_items dci
         JOIN daily_counts dc ON dc.id = dci.count_id
         JOIN users u ON u.id = dc.counted_by
         JOIN products p ON p.id = dci.product_id
         ${where}
         ORDER BY dc.count_date DESC, ABS(dci.difference) DESC`,
        params
      );
      headers = ['Date', 'Status', 'Counted By', 'Product', 'System Qty', 'Counted Qty', 'Difference'];
      rows = r.map((x) => [
        String(x.count_date),
        String(x.status),
        String(x.counted_by),
        String(x.product_name),
        Number(x.system_quantity),
        x.counted_quantity === null ? '' : Number(x.counted_quantity),
        Number(x.difference),
      ]);
    } else {
      title = 'AL QASR Stock Status & Valuation Report';
      const r = await query<Record<string, unknown>>(
        `SELECT name, unit, stock_quantity, min_stock_alert, required_stock, selling_price,
                (stock_quantity * selling_price) AS stock_val,
                CASE WHEN stock_quantity = 0 THEN 'Out of Stock'
                     WHEN stock_quantity <= min_stock_alert THEN 'Low Stock'
                     ELSE 'In Stock' END AS status
         FROM products
         WHERE is_active = 1
         ORDER BY name ASC`
      );
      headers = ['Product Name', 'Unit', 'Stock', 'Min Alert', 'Required', 'Selling Price', 'Stock Value', 'Status'];
      rows = r.map((x) => [
        String(x.name),
        String(x.unit),
        Number(x.stock_quantity),
        Number(x.min_stock_alert),
        Number(x.required_stock),
        Number(x.selling_price).toFixed(2),
        Number(x.stock_val).toFixed(2),
        String(x.status),
      ]);
    }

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
      res.setHeader('Content-Disposition', `attachment; filename="al-qasr-${reportType}.xlsx"`);
      await workbook.xlsx.write(res);
      res.end();
      return;
    }

    if (format === 'pdf') {
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="al-qasr-${reportType}.pdf"`);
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
    res.setHeader('Content-Disposition', `attachment; filename="al-qasr-${reportType}.csv"`);
    res.send(csvLines.join('\n'));
  })
);

export default router;
