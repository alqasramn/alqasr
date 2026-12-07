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
  shopName: z.string().trim().min(2, 'Shop name is required').max(160),
  address: z.string().trim().max(500).optional().default(''),
  phone: z.string().trim().max(40).optional().default(''),
  defaultMinStock: z.coerce.number().int().min(0).max(10000),
  currencySymbol: z.string().trim().min(1).max(10).default('₹'),
  unitsList: z.array(z.string().trim().min(1).max(40)).min(1, 'At least one unit is required'),
  dailyCountReminderTime: z
    .string()
    .regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Reminder time must be in HH:MM (24-hour) format')
    .optional()
    .default('18:00'),
});

function parseUnits(raw: unknown): string[] {
  if (Array.isArray(raw)) return raw.map(String);
  if (typeof raw === 'string') {
    try {
      const p = JSON.parse(raw);
      if (Array.isArray(p)) return p.map(String);
    } catch {
      // ignore
    }
  }
  return ['pcs', 'box', 'pack', 'dozen', 'ream', 'set', 'roll'];
}

router.get(
  '/',
  asyncHandler(async (_req, res) => {
    const row = await queryOne<Record<string, unknown>>('SELECT * FROM shop_settings WHERE id = 1');
    res.json({
      settings: row ? { ...row, units_list: parseUnits(row.units_list) } : null,
    });
  })
);

router.put(
  '/',
  validateBody(updateSettingsSchema),
  asyncHandler(async (req, res) => {
    const d = req.body as z.infer<typeof updateSettingsSchema>;
    const uniqueUnits = Array.from(new Set(d.unitsList.map((u) => u.trim()).filter(Boolean)));

    await execute(
      `UPDATE shop_settings
       SET shop_name = ?,
           address = ?,
           phone = ?,
           default_min_stock = ?,
           currency_symbol = ?,
           units_list = ?,
           daily_count_reminder_time = ?,
           updated_by = ?,
           updated_at = NOW()
       WHERE id = 1`,
      [
        d.shopName,
        d.address,
        d.phone,
        d.defaultMinStock,
        d.currencySymbol,
        JSON.stringify(uniqueUnits),
        d.dailyCountReminderTime,
        req.user!.id,
      ]
    );

    const row = await queryOne<Record<string, unknown>>('SELECT * FROM shop_settings WHERE id = 1');

    await logActivity({
      userId: req.user!.id,
      username: req.user!.username,
      userRole: req.user!.role,
      actionType: 'SETTINGS_UPDATED',
      description: 'Updated AL QASR shop & stock alert settings',
      entityType: 'SHOP_SETTINGS',
      entityId: 1,
      ipAddress: req.ip,
    });

    res.json({
      settings: row ? { ...row, units_list: parseUnits(row.units_list) } : null,
    });
  })
);

router.get(
  '/backup',
  asyncHandler(async (req, res) => {
    const [
      settings,
      products,
      stockMovements,
      dailyCounts,
      dailyCountItems,
      notifications,
      activityLogs,
    ] = await Promise.all([
      query('SELECT * FROM shop_settings'),
      query('SELECT * FROM products ORDER BY id'),
      query('SELECT * FROM stock_movements ORDER BY id'),
      query('SELECT * FROM daily_counts ORDER BY id'),
      query('SELECT * FROM daily_count_items ORDER BY id'),
      query('SELECT * FROM notifications ORDER BY id'),
      query('SELECT * FROM activity_logs ORDER BY id'),
    ]);

    await logActivity({
      userId: req.user!.id,
      username: req.user!.username,
      userRole: req.user!.role,
      actionType: 'BACKUP_EXPORTED',
      description: 'Exported full AL QASR stock database backup JSON',
      entityType: 'SYSTEM',
      ipAddress: req.ip,
    });

    const snapshot = {
      exportedAt: new Date().toISOString(),
      exportedBy: req.user!.username,
      database: 'TiDB',
      data: {
        shop_settings: settings,
        products,
        stock_movements: stockMovements,
        daily_counts: dailyCounts,
        daily_count_items: dailyCountItems,
        notifications,
        activity_logs: activityLogs,
      },
    };

    res.setHeader('Content-Type', 'application/json');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="al-qasr-stock-backup-${new Date().toISOString().slice(0, 10)}.json"`
    );
    res.send(JSON.stringify(snapshot, null, 2));
  })
);

export default router;
