import { Router } from 'express';
import ExcelJS from 'exceljs';
import PDFDocument from 'pdfkit';
import { query, queryOne } from '../db/pool.js';
import { requireAuth } from '../middleware/auth.js';
import { asyncHandler } from '../utils/errors.js';

const router = Router();

export async function fetchNeededList(search = '') {
  const params: unknown[] = [];
  let searchSql = '';
  if (search.trim()) {
    params.push(`%${search.trim()}%`);
    searchSql = 'AND LOWER(name) LIKE LOWER(?)';
  }

  const rows = await query<{
    id: number;
    name: string;
    unit: string;
    selling_price: number;
    stock_quantity: number;
    min_stock_alert: number;
    required_stock: number;
  }>(
    `SELECT id, name, unit, selling_price, stock_quantity, min_stock_alert, required_stock
     FROM products
     WHERE is_active = 1
       AND stock_quantity <= min_stock_alert
       ${searchSql}
     ORDER BY
       CASE WHEN stock_quantity = 0 THEN 0 ELSE 1 END ASC,
       (stock_quantity / NULLIF(min_stock_alert, 0)) ASC,
       stock_quantity ASC,
       name ASC`,
    params
  );

  let grandTotalCost = 0;
  let totalQuantityToBuy = 0;

  const items = rows.map((p) => {
    const qtyToBuy = Math.max(0, Number(p.required_stock) - Number(p.stock_quantity));
    const estCost = Math.round(qtyToBuy * Number(p.selling_price) * 100) / 100;
    grandTotalCost += estCost;
    totalQuantityToBuy += qtyToBuy;
    return {
      ...p,
      quantity_to_buy: qtyToBuy,
      estimated_cost: estCost,
      urgency: Number(p.stock_quantity) === 0 ? 'OUT_OF_STOCK' : 'LOW_STOCK',
    };
  });

  return {
    items,
    summary: {
      totalItems: items.length,
      outOfStockItems: items.filter((i) => i.stock_quantity === 0).length,
      totalQuantityToBuy,
      grandTotalCost: Math.round(grandTotalCost * 100) / 100,
    },
  };
}

router.get(
  '/',
  requireAuth,
  asyncHandler(async (req, res) => {
    const search = typeof req.query.search === 'string' ? req.query.search : '';
    const data = await fetchNeededList(search);
    res.json(data);
  })
);

router.get(
  '/export',
  requireAuth,
  asyncHandler(async (req, res) => {
    const format = req.query.format === 'xlsx' ? 'xlsx' : 'pdf';
    const search = typeof req.query.search === 'string' ? req.query.search : '';
    const { items, summary } = await fetchNeededList(search);
    const shop = await queryOne<{ shop_name: string; currency_symbol: string }>(
      'SELECT shop_name, currency_symbol FROM shop_settings WHERE id = 1'
    );
    const shopName = shop?.shop_name || 'AL QASR';
    const curr = shop?.currency_symbol === '₹' ? 'Rs. ' : `${shop?.currency_symbol || 'Rs.'} `;

    if (format === 'xlsx') {
      const workbook = new ExcelJS.Workbook();
      const sheet = workbook.addWorksheet('Needed List');
      sheet.addRow([`${shopName} – Needed Purchase List`]);
      sheet.addRow([`Generated: ${new Date().toLocaleString()}`]);
      sheet.addRow([]);
      const header = sheet.addRow([
        'Product Name',
        'Unit',
        'Current Stock',
        'Min Stock',
        'Required Stock',
        'Qty to Buy',
        'Selling Price',
        'Estimated Cost',
        'Status',
      ]);
      header.font = { bold: true };
      for (const it of items) {
        sheet.addRow([
          it.name,
          it.unit,
          it.stock_quantity,
          it.min_stock_alert,
          it.required_stock,
          it.quantity_to_buy,
          Number(it.selling_price).toFixed(2),
          Number(it.estimated_cost).toFixed(2),
          it.urgency === 'OUT_OF_STOCK' ? 'Out of Stock' : 'Low Stock',
        ]);
      }
      sheet.addRow([]);
      const totalRow = sheet.addRow([
        'GRAND TOTAL',
        '',
        '',
        '',
        '',
        summary.totalQuantityToBuy,
        '',
        summary.grandTotalCost.toFixed(2),
        '',
      ]);
      totalRow.font = { bold: true };
      sheet.columns.forEach((c) => {
        c.width = 18;
      });
      sheet.getColumn(1).width = 36;

      res.setHeader(
        'Content-Type',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      );
      res.setHeader('Content-Disposition', 'attachment; filename="al-qasr-needed-list.xlsx"');
      await workbook.xlsx.write(res);
      res.end();
      return;
    }

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', 'attachment; filename="al-qasr-needed-list.pdf"');
    const doc = new PDFDocument({ margin: 36, size: 'A4', layout: 'landscape' });
    doc.pipe(res);

    doc.fillColor('#172554').fontSize(18).font('Helvetica-Bold').text(`${shopName} – Needed Stock List`);
    doc
      .fillColor('#64748B')
      .fontSize(9)
      .font('Helvetica')
      .text(
        `Generated: ${new Date().toLocaleString()}   |   Items to buy: ${summary.totalItems}   |   Total Qty: ${summary.totalQuantityToBuy}   |   Est. Cost: ${curr}${summary.grandTotalCost.toFixed(2)}`
      );
    doc.moveDown(1);

    const headers = ['Product Name', 'Unit', 'Current', 'Min', 'Required', 'Buy Qty', 'Price', 'Est. Cost'];
    const widths = [230, 55, 65, 55, 65, 70, 80, 100];
    const startX = 36;
    let y = doc.y;

    doc.rect(startX, y, widths.reduce((a, b) => a + b, 0), 20).fill('#172554');
    doc.fillColor('#FFFFFF').fontSize(8.5).font('Helvetica-Bold');
    let x = startX;
    headers.forEach((h, i) => {
      doc.text(h, x + 4, y + 6, { width: widths[i] - 8, align: i >= 2 ? 'right' : 'left' });
      x += widths[i];
    });
    y += 24;

    doc.font('Helvetica').fillColor('#0F172A').fontSize(8.5);
    for (const it of items) {
      if (y > doc.page.height - 60) {
        doc.addPage();
        y = 40;
      }
      const rowVals = [
        it.name,
        it.unit,
        String(it.stock_quantity),
        String(it.min_stock_alert),
        String(it.required_stock),
        String(it.quantity_to_buy),
        `${curr}${Number(it.selling_price).toFixed(2)}`,
        `${curr}${Number(it.estimated_cost).toFixed(2)}`,
      ];
      x = startX;
      rowVals.forEach((v, i) => {
        doc.text(v, x + 4, y, { width: widths[i] - 8, ellipsis: true, align: i >= 2 ? 'right' : 'left' });
        x += widths[i];
      });
      y += 18;
    }

    y += 8;
    doc.strokeColor('#CBD5E1').moveTo(startX, y).lineTo(startX + widths.reduce((a, b) => a + b, 0), y).stroke();
    y += 8;
    doc.font('Helvetica-Bold').fontSize(10).fillColor('#172554');
    doc.text(
      `Grand Total (${summary.totalItems} items, ${summary.totalQuantityToBuy} units): ${curr}${summary.grandTotalCost.toFixed(2)}`,
      startX,
      y,
      { align: 'right', width: widths.reduce((a, b) => a + b, 0) }
    );

    doc.end();
  })
);

export default router;
