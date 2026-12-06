import { Router } from 'express';
import { z } from 'zod';
import { execute, query, queryOne } from '../db/pool.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { validateBody } from '../middleware/validate.js';
import { logActivity } from '../services/auditService.js';
import { asyncHandler } from '../utils/errors.js';

const router = Router();
router.use(requireAuth, requireRole('ADMIN'));

const updateSettingsSchema = z.object({
  shopName: z.string().trim().min(2).max(160),
  tagline: z.string().trim().max(255).optional().default(''),
  address: z.string().trim().max(500).optional().default(''),
  phone: z.string().trim().max(40).optional().default(''),
  email: z.string().trim().max(150).optional().default(''),
  gstNumber: z.string().trim().max(50).optional().default(''),
  currencySymbol: z.string().trim().min(1).max(10).default('₹'),
  invoicePrefix: z.string().trim().min(1).max(20).default('AQ'),
  defaultMinStock: z.coerce.number().int().min(0).max(10000),
  maxSalesmanDiscountPercent: z.coerce.number().min(0).max(100),
  taxRatePercent: z.coerce.number().min(0).max(100),
  receiptFooter: z.string().trim().max(500).optional().default(''),
  whatsappWebhookUrl: z.string().trim().max(500).optional().default(''),
});

router.get(
  '/',
  asyncHandler(async (_req, res) => {
    const settings = await queryOne('SELECT * FROM shop_settings WHERE id = 1');
    res.json({ settings });
  })
);

router.put(
  '/',
  validateBody(updateSettingsSchema),
  asyncHandler(async (req, res) => {
    const d = req.body as z.infer<typeof updateSettingsSchema>;

    await execute(
      `UPDATE shop_settings
       SET shop_name = ?,
           tagline = ?,
           address = ?,
           phone = ?,
           email = ?,
           gst_number = ?,
           currency_symbol = ?,
           invoice_prefix = ?,
           default_min_stock = ?,
           max_salesman_discount_percent = ?,
           tax_rate_percent = ?,
           receipt_footer = ?,
           whatsapp_webhook_url = ?,
           updated_by = ?,
           updated_at = NOW()
       WHERE id = 1`,
      [
        d.shopName,
        d.tagline,
        d.address,
        d.phone,
        d.email,
        d.gstNumber,
        d.currencySymbol,
        d.invoicePrefix.toUpperCase(),
        d.defaultMinStock,
        d.maxSalesmanDiscountPercent,
        d.taxRatePercent,
        d.receiptFooter,
        d.whatsappWebhookUrl,
        req.user!.id,
      ]
    );

    const settings = await queryOne('SELECT * FROM shop_settings WHERE id = 1');

    await logActivity({
      userId: req.user!.id,
      username: req.user!.username,
      userRole: req.user!.role,
      actionType: 'SETTINGS_UPDATED',
      description: 'Updated AL QASR shop & billing settings',
      entityType: 'SHOP_SETTINGS',
      entityId: 1,
      ipAddress: req.ip,
    });

    res.json({ settings });
  })
);

router.get(
  '/backup',
  asyncHandler(async (req, res) => {
    const [
      settings,
      categories,
      products,
      suppliers,
      purchases,
      purchaseItems,
      sales,
      saleItems,
      returns,
      stockMovements,
      expenses,
      activityLogs,
    ] = await Promise.all([
      query('SELECT * FROM shop_settings'),
      query('SELECT * FROM categories ORDER BY id'),
      query('SELECT * FROM products ORDER BY id'),
      query('SELECT * FROM suppliers ORDER BY id'),
      query('SELECT * FROM purchases ORDER BY id'),
      query('SELECT * FROM purchase_items ORDER BY id'),
      query('SELECT * FROM sales ORDER BY id'),
      query('SELECT * FROM sale_items ORDER BY id'),
      query('SELECT * FROM returns ORDER BY id'),
      query('SELECT * FROM stock_movements ORDER BY id'),
      query('SELECT * FROM expenses ORDER BY id'),
      query('SELECT * FROM activity_logs ORDER BY id'),
    ]);

    await logActivity({
      userId: req.user!.id,
      username: req.user!.username,
      userRole: req.user!.role,
      actionType: 'BACKUP_EXPORTED',
      description: 'Exported full AL QASR database backup snapshot',
      entityType: 'SYSTEM',
      ipAddress: req.ip,
    });

    const snapshot = {
      exportedAt: new Date().toISOString(),
      exportedBy: req.user!.username,
      database: 'TiDB',
      data: {
        shop_settings: settings,
        categories,
        products,
        suppliers,
        purchases,
        purchase_items: purchaseItems,
        sales,
        sale_items: saleItems,
        returns,
        stock_movements: stockMovements,
        expenses,
        activity_logs: activityLogs,
      },
    };

    res.setHeader('Content-Type', 'application/json');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="al-qasr-backup-${new Date().toISOString().slice(0, 10)}.json"`
    );
    res.send(JSON.stringify(snapshot, null, 2));
  })
);

export default router;
