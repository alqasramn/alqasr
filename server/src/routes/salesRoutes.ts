import { Router } from 'express';
import crypto from 'crypto';
import PDFDocument from 'pdfkit';
import { z } from 'zod';
import { query, queryOne, withTransaction } from '../db/pool.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { validateBody } from '../middleware/validate.js';
import { logActivity } from '../services/auditService.js';
import { addCostLayer, consumeCostLayersFIFO } from '../services/costLayerService.js';
import { createNotification, syncProductStockAlerts } from '../services/notificationService.js';
import { AppError, asyncHandler } from '../utils/errors.js';

const router = Router();

const createSaleSchema = z.object({
  customerName: z.string().trim().max(160).optional().nullable(),
  customerPhone: z.string().trim().max(40).optional().nullable(),
  paymentMethod: z.enum(['CASH', 'UPI']),
  paymentReference: z.string().trim().max(120).optional().nullable(),
  discountPercent: z.coerce.number().min(0).max(100).optional().default(0),
  notes: z.string().trim().max(500).optional().nullable(),
  items: z
    .array(
      z.object({
        productId: z.coerce.number().int().positive(),
        quantity: z.coerce.number().int().positive('Item quantity must be at least 1'),
      })
    )
    .min(1, 'Cart cannot be empty'),
});

const createReturnSchema = z.object({
  reason: z.string().trim().min(2, 'Return reason is required').max(255),
  refundMethod: z.enum(['CASH', 'UPI']),
  restockItems: z.boolean().default(true),
  items: z
    .array(
      z.object({
        saleItemId: z.coerce.number().int().positive(),
        quantity: z.coerce.number().int().positive(),
      })
    )
    .min(1, 'Select at least one item to return'),
});

router.get(
  '/',
  requireAuth,
  asyncHandler(async (req, res) => {
    const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
    const paymentMethod = typeof req.query.paymentMethod === 'string' ? req.query.paymentMethod : '';
    const status = typeof req.query.status === 'string' ? req.query.status : '';
    const salesmanIdParam = req.query.salesmanId ? Number(req.query.salesmanId) : null;
    const fromDate = typeof req.query.fromDate === 'string' ? req.query.fromDate : null;
    const toDate = typeof req.query.toDate === 'string' ? req.query.toDate : null;
    const limit = Math.min(Number(req.query.limit || 100), 500);

    const conditions: string[] = [];
    const params: unknown[] = [];

    if (req.user!.role === 'SALESMAN') {
      params.push(req.user!.id);
      conditions.push('s.salesman_id = ?');
    } else if (salesmanIdParam && Number.isInteger(salesmanIdParam)) {
      params.push(salesmanIdParam);
      conditions.push('s.salesman_id = ?');
    }

    if (search) {
      const pattern = `%${search}%`;
      params.push(pattern, pattern, pattern);
      conditions.push(
        `(LOWER(s.invoice_number) LIKE LOWER(?) OR LOWER(COALESCE(s.customer_name, '')) LIKE LOWER(?) OR LOWER(COALESCE(s.customer_phone, '')) LIKE LOWER(?))`
      );
    }

    if (paymentMethod && paymentMethod !== 'ALL') {
      params.push(paymentMethod);
      conditions.push('s.payment_method = ?');
    }

    if (status && status !== 'ALL') {
      params.push(status);
      conditions.push('s.status = ?');
    }

    if (fromDate) {
      params.push(fromDate);
      conditions.push('s.created_at >= CAST(? AS DATE)');
    }

    if (toDate) {
      params.push(toDate);
      conditions.push('s.created_at < DATE_ADD(CAST(? AS DATE), INTERVAL 1 DAY)');
    }

    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    params.push(limit);

    const selectCost = req.user!.role === 'ADMIN' ? 's.total_cost,' : '';

    const sales = await query(
      `SELECT s.id, s.invoice_number, s.salesman_id, u.name AS salesman_name, u.username AS salesman_username,
              s.customer_name, s.customer_phone, s.subtotal, s.discount_amount, s.discount_percent,
              s.tax_amount, s.total_amount, ${selectCost} s.payment_method, s.payment_reference,
              s.status, s.notes, s.created_at,
              (SELECT COUNT(*) FROM sale_items si WHERE si.sale_id = s.id) AS item_count
       FROM sales s
       JOIN users u ON u.id = s.salesman_id
       ${where}
       ORDER BY s.created_at DESC, s.id DESC
       LIMIT ?`,
      params
    );

    res.json({ sales });
  })
);

router.get(
  '/:id',
  requireAuth,
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) throw new AppError(400, 'Invalid sale ID');

    const sale = await queryOne<Record<string, unknown>>(
      `SELECT s.*, u.name AS salesman_name, u.username AS salesman_username
       FROM sales s
       JOIN users u ON u.id = s.salesman_id
       WHERE s.id = ?`,
      [id]
    );

    if (!sale) throw new AppError(404, 'Sale invoice not found');

    if (req.user!.role === 'SALESMAN' && sale.salesman_id !== req.user!.id) {
      throw new AppError(403, 'You can only view your own sales invoices');
    }

    const items = await query<Record<string, unknown>>(
      `SELECT si.*, p.unit
       FROM sale_items si
       LEFT JOIN products p ON p.id = si.product_id
       WHERE si.sale_id = ?
       ORDER BY si.id ASC`,
      [id]
    );

    const returns = await query(
      `SELECT r.*, u.name AS processed_by_name
       FROM returns r
       JOIN users u ON u.id = r.processed_by
       WHERE r.sale_id = ?
       ORDER BY r.created_at DESC`,
      [id]
    );

    const sanitizedSale =
      req.user!.role === 'SALESMAN'
        ? (({ total_cost: _omit, ...rest }) => rest)(sale)
        : sale;

    const sanitizedItems =
      req.user!.role === 'SALESMAN'
        ? items.map(({ unit_cost: _omit, ...rest }) => rest)
        : items;

    res.json({
      sale: sanitizedSale,
      items: sanitizedItems,
      returns,
    });
  })
);

router.post(
  '/',
  requireAuth,
  validateBody(createSaleSchema),
  asyncHandler(async (req, res) => {
    const data = req.body as z.infer<typeof createSaleSchema>;

    const mergedMap = new Map<number, number>();
    for (const item of data.items) {
      mergedMap.set(item.productId, (mergedMap.get(item.productId) || 0) + item.quantity);
    }
    const sortedProductIds = Array.from(mergedMap.keys()).sort((a, b) => a - b);

    const createdSale = await withTransaction(async (db) => {
      const settingsRow = await db.queryOne<{
        shop_name: string;
        invoice_prefix: string;
        max_salesman_discount_percent: number;
        tax_rate_percent: number;
      }>(
        `SELECT shop_name, invoice_prefix, max_salesman_discount_percent, tax_rate_percent
         FROM shop_settings WHERE id = 1`
      );
      const settings = settingsRow || {
        shop_name: 'AL QASR',
        invoice_prefix: 'AQ',
        max_salesman_discount_percent: 15,
        tax_rate_percent: 0,
      };

      if (
        req.user!.role === 'SALESMAN' &&
        data.discountPercent > Number(settings.max_salesman_discount_percent)
      ) {
        throw new AppError(
          403,
          `Discount exceeds authorized salesman limit of ${settings.max_salesman_discount_percent}%`
        );
      }

      const lockedProducts = new Map<number, Record<string, unknown>>();
      for (const pid of sortedProductIds) {
        const prod = await db.queryOne<Record<string, unknown>>(
          'SELECT * FROM products WHERE id = ? FOR UPDATE',
          [pid]
        );
        if (!prod) {
          throw new AppError(404, `Product ID ${pid} not found`);
        }
        if (!prod.is_active) {
          throw new AppError(400, `Product "${prod.name}" is deactivated and cannot be sold`);
        }
        const qtyNeeded = mergedMap.get(pid)!;
        if (Number(prod.stock_quantity) < qtyNeeded) {
          throw new AppError(
            400,
            `Insufficient stock for "${prod.name}". Available: ${prod.stock_quantity}, requested: ${qtyNeeded}`
          );
        }
        lockedProducts.set(pid, prod);
      }

      let customerId: number | null = null;
      if (data.customerName && data.customerName.trim()) {
        const custRes = await db.execute(
          `INSERT INTO customers (name, phone) VALUES (?, ?)`,
          [data.customerName.trim(), data.customerPhone?.trim() || null]
        );
        customerId = custRes.insertId;
      }

      let subtotal = 0;
      const preparedItems: Array<{
        productId: number;
        productName: string;
        productCode: string;
        unit: string;
        quantity: number;
        unitPrice: number;
        unitCost: number;
        lineTotal: number;
        prevStock: number;
        newStock: number;
        minStockAlert: number;
      }> = [];

      let totalCost = 0;

      for (const pid of sortedProductIds) {
        const prod = lockedProducts.get(pid)!;
        const qty = mergedMap.get(pid)!;
        const unitPrice = Number(prod.selling_price);
        const lineTotal = Math.round(unitPrice * qty * 100) / 100;
        subtotal += lineTotal;

        const fifo = await consumeCostLayersFIFO(db, pid, qty, Number(prod.purchase_price));
        totalCost += fifo.totalCost;

        const prevStock = Number(prod.stock_quantity);
        const newStock = prevStock - qty;

        preparedItems.push({
          productId: pid,
          productName: String(prod.name),
          productCode: String(prod.product_code),
          unit: String(prod.unit),
          quantity: qty,
          unitPrice,
          unitCost: fifo.averageUnitCost,
          lineTotal,
          prevStock,
          newStock,
          minStockAlert: Number(prod.min_stock_alert),
        });
      }

      subtotal = Math.round(subtotal * 100) / 100;
      const discountAmount = Math.round(((subtotal * data.discountPercent) / 100) * 100) / 100;
      const discountedSubtotal = Math.max(0, subtotal - discountAmount);
      const taxRate = Number(settings.tax_rate_percent || 0);
      const taxAmount = Math.round(((discountedSubtotal * taxRate) / 100) * 100) / 100;
      const totalAmount = Math.round((discountedSubtotal + taxAmount) * 100) / 100;

      const dateTag = new Date().toISOString().slice(0, 10).replace(/-/g, '');
      const randTag = crypto.randomBytes(2).toString('hex').toUpperCase();
      const invoiceNumber = `${settings.invoice_prefix}-${dateTag}-${randTag}`;

      const saleInsert = await db.execute(
        `INSERT INTO sales (
          invoice_number, salesman_id, customer_id, customer_name, customer_phone,
          subtotal, discount_amount, discount_percent, tax_amount, total_amount, total_cost,
          payment_method, payment_reference, status, notes
        ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,'COMPLETED',?)`,
        [
          invoiceNumber,
          req.user!.id,
          customerId,
          data.customerName?.trim() || 'Walk-in Customer',
          data.customerPhone?.trim() || null,
          subtotal,
          discountAmount,
          data.discountPercent,
          taxAmount,
          totalAmount,
          Math.round(totalCost * 100) / 100,
          data.paymentMethod,
          data.paymentReference?.trim() || null,
          data.notes?.trim() || null,
        ]
      );

      const sale = (await db.queryOne<Record<string, unknown>>('SELECT * FROM sales WHERE id = ?', [
        saleInsert.insertId,
      ]))!;

      for (const item of preparedItems) {
        await db.execute(
          `INSERT INTO sale_items (
            sale_id, product_id, product_name, product_code, quantity,
            unit_price, unit_cost, discount_amount, line_total
          ) VALUES (?,?,?,?,?,?,?,0,?)`,
          [
            sale.id,
            item.productId,
            item.productName,
            item.productCode,
            item.quantity,
            item.unitPrice,
            item.unitCost,
            item.lineTotal,
          ]
        );

        await db.execute('UPDATE products SET stock_quantity = ?, updated_at = NOW() WHERE id = ?', [
          item.newStock,
          item.productId,
        ]);

        await db.execute(
          `INSERT INTO stock_movements (
            product_id, previous_quantity, quantity_changed, new_quantity,
            movement_type, reason, reference_type, reference_id, user_id, user_role
          ) VALUES (?, ?, ?, ?, 'SALE', ?, 'SALE', ?, ?, ?)`,
          [
            item.productId,
            item.prevStock,
            -item.quantity,
            item.newStock,
            `POS Sale ${invoiceNumber}`,
            String(sale.id),
            req.user!.id,
            req.user!.role,
          ]
        );

        await syncProductStockAlerts(db, {
          productId: item.productId,
          productName: item.productName,
          productCode: item.productCode,
          unit: item.unit,
          newQuantity: item.newStock,
          minStockAlert: item.minStockAlert,
          isActive: true,
          actorId: req.user!.id,
        });
      }

      await createNotification(db, {
        type: 'SALE_COMPLETED',
        title: `Sale completed: ${invoiceNumber}`,
        message: `${req.user!.name} completed invoice ${invoiceNumber} (${data.paymentMethod}) for ${totalAmount.toFixed(2)}.`,
        severity: 'INFO',
        entityType: 'SALE',
        entityId: Number(sale.id),
        targetRole: 'ADMIN',
        createdBy: req.user!.id,
      });

      await logActivity(
        {
          userId: req.user!.id,
          username: req.user!.username,
          userRole: req.user!.role,
          actionType: 'SALE_CREATED',
          description: `Generated invoice ${invoiceNumber} (${preparedItems.length} item(s), total ${totalAmount.toFixed(2)}, ${data.paymentMethod})`,
          entityType: 'SALE',
          entityId: Number(sale.id),
          metadata: { invoiceNumber, totalAmount, paymentMethod: data.paymentMethod },
          ipAddress: req.ip,
        },
        db
      );

      return { sale, items: preparedItems };
    });

    const sanitizedSale =
      req.user!.role === 'SALESMAN'
        ? (({ total_cost: _omit, ...rest }) => rest)(createdSale.sale)
        : createdSale.sale;

    res.status(201).json({ sale: sanitizedSale, items: createdSale.items });
  })
);

router.post(
  '/:id/returns',
  requireAuth,
  requireRole('ADMIN'),
  validateBody(createReturnSchema),
  asyncHandler(async (req, res) => {
    const saleId = Number(req.params.id);
    if (!Number.isInteger(saleId)) throw new AppError(400, 'Invalid sale ID');
    const data = req.body as z.infer<typeof createReturnSchema>;

    const result = await withTransaction(async (db) => {
      const sale = await db.queryOne<Record<string, unknown>>(
        'SELECT * FROM sales WHERE id = ? FOR UPDATE',
        [saleId]
      );
      if (!sale) throw new AppError(404, 'Sale invoice not found');

      const saleItems = await db.query<Record<string, unknown>>(
        'SELECT * FROM sale_items WHERE sale_id = ? FOR UPDATE',
        [saleId]
      );
      const saleItemMap = new Map(saleItems.map((si) => [Number(si.id), si]));

      let totalRefund = 0;
      const processedItems: Array<{
        saleItemId: number;
        productId: number;
        quantity: number;
        unitPrice: number;
        unitCost: number;
        refundAmount: number;
      }> = [];

      const netRatio =
        Number(sale.subtotal) > 0 ? Number(sale.total_amount) / Number(sale.subtotal) : 1;

      for (const reqItem of data.items) {
        const si = saleItemMap.get(reqItem.saleItemId);
        if (!si) {
          throw new AppError(400, `Sale item ${reqItem.saleItemId} does not belong to this invoice`);
        }
        const returnable = Number(si.quantity) - Number(si.returned_quantity);
        if (reqItem.quantity > returnable) {
          throw new AppError(
            400,
            `Cannot return ${reqItem.quantity} of "${si.product_name}". Only ${returnable} unit(s) remain returnable.`
          );
        }
        const refundAmt = Math.round(Number(si.unit_price) * reqItem.quantity * netRatio * 100) / 100;
        totalRefund += refundAmt;
        processedItems.push({
          saleItemId: Number(si.id),
          productId: Number(si.product_id),
          quantity: reqItem.quantity,
          unitPrice: Number(si.unit_price),
          unitCost: Number(si.unit_cost),
          refundAmount: refundAmt,
        });
      }

      totalRefund = Math.round(totalRefund * 100) / 100;
      const returnNumber = `RET-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${crypto
        .randomBytes(2)
        .toString('hex')
        .toUpperCase()}`;

      const retInsert = await db.execute(
        `INSERT INTO returns (
          return_number, sale_id, processed_by, reason, refund_method, total_refund_amount, restock_items
        ) VALUES (?,?,?,?,?,?,?)`,
        [
          returnNumber,
          saleId,
          req.user!.id,
          data.reason,
          data.refundMethod,
          totalRefund,
          data.restockItems ? 1 : 0,
        ]
      );
      const retRecord = (await db.queryOne<Record<string, unknown>>(
        'SELECT * FROM returns WHERE id = ?',
        [retInsert.insertId]
      ))!;

      for (const item of processedItems) {
        await db.execute(
          `INSERT INTO return_items (
            return_id, sale_item_id, product_id, quantity, unit_price, refund_amount, restocked
          ) VALUES (?,?,?,?,?,?,?)`,
          [
            retRecord.id,
            item.saleItemId,
            item.productId,
            item.quantity,
            item.unitPrice,
            item.refundAmount,
            data.restockItems ? 1 : 0,
          ]
        );

        await db.execute(`UPDATE sale_items SET returned_quantity = returned_quantity + ? WHERE id = ?`, [
          item.quantity,
          item.saleItemId,
        ]);

        if (data.restockItems) {
          const prod = (await db.queryOne<Record<string, unknown>>(
            'SELECT * FROM products WHERE id = ? FOR UPDATE',
            [item.productId]
          ))!;
          const prevQty = Number(prod.stock_quantity);
          const newQty = prevQty + item.quantity;

          await db.execute('UPDATE products SET stock_quantity = ?, updated_at = NOW() WHERE id = ?', [
            newQty,
            item.productId,
          ]);

          await addCostLayer(db, {
            productId: item.productId,
            sourceType: 'RETURN',
            sourceId: Number(retRecord.id),
            unitCost: item.unitCost,
            quantity: item.quantity,
          });

          await db.execute(
            `INSERT INTO stock_movements (
              product_id, previous_quantity, quantity_changed, new_quantity,
              movement_type, reason, reference_type, reference_id, user_id, user_role
            ) VALUES (?, ?, ?, ?, 'RETURN', ?, 'RETURN', ?, ?, ?)`,
            [
              item.productId,
              prevQty,
              item.quantity,
              newQty,
              `Sales return ${returnNumber} (${data.reason})`,
              String(retRecord.id),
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
      }

      const updatedItems = await db.query<{ quantity: number; returned_quantity: number }>(
        'SELECT quantity, returned_quantity FROM sale_items WHERE sale_id = ?',
        [saleId]
      );
      const allReturned = updatedItems.every((r) => r.returned_quantity >= r.quantity);
      const nextStatus = allReturned ? 'RETURNED' : 'PARTIALLY_RETURNED';

      await db.execute('UPDATE sales SET status = ?, updated_at = NOW() WHERE id = ?', [
        nextStatus,
        saleId,
      ]);

      await logActivity(
        {
          userId: req.user!.id,
          username: req.user!.username,
          userRole: req.user!.role,
          actionType: 'RETURN_PROCESSED',
          description: `Processed return ${returnNumber} for invoice ${sale.invoice_number} (Refund: ${totalRefund.toFixed(2)}, Restocked: ${data.restockItems})`,
          entityType: 'RETURN',
          entityId: Number(retRecord.id),
          metadata: {
            saleId,
            invoiceNumber: sale.invoice_number,
            totalRefund,
            restockItems: data.restockItems,
          },
          ipAddress: req.ip,
        },
        db
      );

      return retRecord;
    });

    res.status(201).json({ returnRecord: result });
  })
);

router.get(
  '/:id/invoice-pdf',
  requireAuth,
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) throw new AppError(400, 'Invalid sale ID');

    const sale = await queryOne<Record<string, unknown>>(
      `SELECT s.*, u.name AS salesman_name
       FROM sales s
       JOIN users u ON u.id = s.salesman_id
       WHERE s.id = ?`,
      [id]
    );
    if (!sale) throw new AppError(404, 'Invoice not found');

    if (req.user!.role === 'SALESMAN' && sale.salesman_id !== req.user!.id) {
      throw new AppError(403, 'Unauthorized to download another salesman invoice');
    }

    const items = await query<Record<string, unknown>>(
      'SELECT * FROM sale_items WHERE sale_id = ? ORDER BY id ASC',
      [id]
    );
    const shopRow = await queryOne<Record<string, unknown>>('SELECT * FROM shop_settings WHERE id = 1');
    const shop = shopRow || {
      shop_name: 'AL QASR',
      tagline: 'Stationery Shop Management',
      address: '',
      phone: '',
      gst_number: '',
      currency_symbol: 'INR ',
      receipt_footer: 'Thank you for shopping with AL QASR!',
    };
    const curr = shop.currency_symbol === '₹' ? 'Rs. ' : `${shop.currency_symbol} `;

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${sale.invoice_number}.pdf"`);

    const doc = new PDFDocument({ margin: 40, size: 'A4' });
    doc.pipe(res);

    doc.fillColor('#172554').fontSize(22).font('Helvetica-Bold').text(String(shop.shop_name || 'AL QASR'));
    if (shop.tagline) {
      doc.fillColor('#475569').fontSize(10).font('Helvetica').text(String(shop.tagline));
    }
    if (shop.address || shop.phone) {
      doc.fontSize(9).text(`${shop.address || ''}  ${shop.phone ? '| Tel: ' + shop.phone : ''}`);
    }
    if (shop.gst_number) {
      doc.fontSize(9).text(`GSTIN: ${shop.gst_number}`);
    }

    doc.moveDown(0.8);
    doc.strokeColor('#CBD5E1').lineWidth(1).moveTo(40, doc.y).lineTo(555, doc.y).stroke();
    doc.moveDown(0.8);

    const infoY = doc.y;
    doc.fillColor('#0F172A').fontSize(11).font('Helvetica-Bold').text(`INVOICE: ${sale.invoice_number}`, 40, infoY);
    doc.fontSize(9).font('Helvetica').fillColor('#334155');
    doc.text(`Date: ${new Date(String(sale.created_at)).toLocaleString()}`, 40, infoY + 16);
    doc.text(`Salesman: ${sale.salesman_name}`, 40, infoY + 30);

    doc.text(`Customer: ${sale.customer_name || 'Walk-in Customer'}`, 330, infoY + 2);
    if (sale.customer_phone) doc.text(`Phone: ${sale.customer_phone}`, 330, infoY + 16);
    doc.text(
      `Payment: ${sale.payment_method}${sale.payment_reference ? ` (${sale.payment_reference})` : ''}`,
      330,
      infoY + 30
    );

    doc.moveDown(2.5);

    const tableTop = doc.y;
    doc.rect(40, tableTop, 515, 22).fill('#172554');
    doc.fillColor('#FFFFFF').fontSize(9).font('Helvetica-Bold');
    doc.text('#', 48, tableTop + 6, { width: 24 });
    doc.text('Item', 74, tableTop + 6, { width: 220 });
    doc.text('Qty', 300, tableTop + 6, { width: 45, align: 'right' });
    doc.text('Rate', 355, tableTop + 6, { width: 85, align: 'right' });
    doc.text('Amount', 450, tableTop + 6, { width: 95, align: 'right' });

    let y = tableTop + 28;
    doc.font('Helvetica').fillColor('#0F172A');

    items.forEach((item, idx) => {
      if (y > 740) {
        doc.addPage();
        y = 50;
      }
      doc.fontSize(9);
      doc.text(String(idx + 1), 48, y, { width: 24 });
      doc.text(`${item.product_name} (${item.product_code})`, 74, y, { width: 220 });
      doc.text(String(item.quantity), 300, y, { width: 45, align: 'right' });
      doc.text(`${curr}${Number(item.unit_price).toFixed(2)}`, 355, y, { width: 85, align: 'right' });
      doc.text(`${curr}${Number(item.line_total).toFixed(2)}`, 450, y, { width: 95, align: 'right' });
      y += 20;
    });

    y += 10;
    doc.strokeColor('#E2E8F0').moveTo(320, y).lineTo(555, y).stroke();
    y += 10;

    doc.fontSize(9).fillColor('#334155');
    doc.text('Subtotal:', 340, y, { width: 100, align: 'right' });
    doc.text(`${curr}${Number(sale.subtotal).toFixed(2)}`, 450, y, { width: 95, align: 'right' });
    y += 15;

    if (Number(sale.discount_amount) > 0) {
      doc.text(`Discount (${Number(sale.discount_percent)}%):`, 340, y, { width: 100, align: 'right' });
      doc.text(`-${curr}${Number(sale.discount_amount).toFixed(2)}`, 450, y, { width: 95, align: 'right' });
      y += 15;
    }

    if (Number(sale.tax_amount) > 0) {
      doc.text('Tax:', 340, y, { width: 100, align: 'right' });
      doc.text(`${curr}${Number(sale.tax_amount).toFixed(2)}`, 450, y, { width: 95, align: 'right' });
      y += 15;
    }

    doc.fontSize(12).font('Helvetica-Bold').fillColor('#172554');
    doc.text('Total Payable:', 320, y + 4, { width: 120, align: 'right' });
    doc.text(`${curr}${Number(sale.total_amount).toFixed(2)}`, 450, y + 4, { width: 95, align: 'right' });

    doc.moveDown(3);
    doc.fontSize(8.5).font('Helvetica').fillColor('#64748B').text(String(shop.receipt_footer || ''), 40, doc.y, {
      align: 'center',
      width: 515,
    });

    doc.end();
  })
);

export default router;
