import { Router } from 'express';
import path from 'path';
import { z } from 'zod';
import { env } from '../config/env.js';
import { execute, query, queryOne } from '../db/pool.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { validateBody } from '../middleware/validate.js';
import { logActivity } from '../services/auditService.js';
import { ensureDeveloperUpdateSchema } from '../services/developerSchema.js';
import { isWebPushConfigured } from '../services/pushService.js';
import { AppError, asyncHandler } from '../utils/errors.js';

const router = Router();

const announcementSchema = z.object({
  title: z.string().trim().min(2, 'Title is required').max(200),
  message: z.string().trim().min(2, 'Message is required').max(2000),
  severity: z.enum(['INFO', 'WARNING', 'CRITICAL', 'SUCCESS']).default('INFO'),
  targetRole: z.enum(['ALL', 'ADMIN', 'STAFF']).default('ALL'),
});

router.get(
  '/',
  requireAuth,
  asyncHandler(async (req, res) => {
    await ensureDeveloperUpdateSchema();

    const role = req.user!.role;
    const userId = req.user!.id;
    const onlyUnread = req.query.unread === 'true';

    const rows = await query<Record<string, unknown>>(
      `SELECT n.*,
              (CASE WHEN nr.user_id IS NOT NULL THEN 1 ELSE 0 END) AS is_read,
              na.file_name AS attachment_name,
              na.mime_type AS attachment_mime,
              na.file_size AS attachment_size
       FROM notifications n
       LEFT JOIN notification_reads nr ON nr.notification_id = n.id AND nr.user_id = ?
       LEFT JOIN notification_attachments na ON na.id = n.attachment_id
       WHERE (n.target_role = 'ALL' OR n.target_role = ?)
       ${onlyUnread ? 'AND nr.user_id IS NULL' : ''}
       ORDER BY n.created_at DESC, n.id DESC
       LIMIT 100`,
      [userId, role]
    );

    const unreadRow = await queryOne<{ cnt: number }>(
      `SELECT COUNT(*) AS cnt
       FROM notifications n
       LEFT JOIN notification_reads nr ON nr.notification_id = n.id AND nr.user_id = ?
       WHERE (n.target_role = 'ALL' OR n.target_role = ?) AND nr.user_id IS NULL`,
      [userId, role]
    );

    res.json({
      notifications: rows.map((r) => ({
        ...r,
        is_read: Boolean(r.is_read),
        is_resolved: Boolean(r.is_resolved),
        is_manual: Boolean(r.is_manual),
      })),
      unreadCount: Number(unreadRow?.cnt || 0),
    });
  })
);

router.get(
  '/manuals',
  requireAuth,
  asyncHandler(async (req, res) => {
    await ensureDeveloperUpdateSchema();
    const role = req.user!.role;

    const manuals = await query<Record<string, unknown>>(
      `SELECT n.id AS notification_id, n.title, n.message, n.target_role, n.created_at,
              na.id AS attachment_id, na.file_name, na.mime_type, na.file_size
       FROM notifications n
       JOIN notification_attachments na ON na.id = n.attachment_id
       WHERE (n.is_manual = 1 OR n.type = 'USER_MANUAL')
         AND (n.target_role = 'ALL' OR n.target_role = ?)
       ORDER BY n.created_at DESC, n.id DESC
       LIMIT 30`,
      [role]
    );

    res.json({ manuals });
  })
);

router.get(
  '/attachments/:id',
  requireAuth,
  asyncHandler(async (req, res) => {
    await ensureDeveloperUpdateSchema();

    const id = Number(req.params.id);
    if (!Number.isInteger(id)) throw new AppError(400, 'Invalid attachment ID');

    const att = await queryOne<{
      file_name: string;
      mime_type: string;
      file_data: Buffer;
      target_role: string;
    }>(
      `SELECT na.file_name, na.mime_type, na.file_data,
              COALESCE(n.target_role, na.target_role) AS target_role
       FROM notification_attachments na
       LEFT JOIN notifications n ON n.attachment_id = na.id
       WHERE na.id = ?
       LIMIT 1`,
      [id]
    );
    if (!att) throw new AppError(404, 'Attachment not found');

    if (att.target_role !== 'ALL' && att.target_role !== req.user!.role && req.user!.role !== 'ADMIN') {
      throw new AppError(403, 'You do not have access to this attachment');
    }

    const safeName = path.basename(att.file_name).replace(/["\r\n]/g, '_');
    const disposition = req.query.download === '1' ? 'attachment' : 'inline';
    res.setHeader('Content-Type', att.mime_type);
    res.setHeader('Content-Disposition', `${disposition}; filename="${safeName}"`);
    res.setHeader('Cache-Control', 'private, max-age=3600');
    res.send(att.file_data);
  })
);

router.get(
  '/push-config',
  requireAuth,
  asyncHandler(async (_req, res) => {
    await ensureDeveloperUpdateSchema();
    res.json({
      enabled: isWebPushConfigured(),
      publicKey: env.vapid.publicKey || null,
    });
  })
);

const pushSubscriptionSchema = z.object({
  endpoint: z.string().url().max(512),
  keys: z.object({
    p256dh: z.string().min(10).max(255),
    auth: z.string().min(6).max(255),
  }),
});

router.post(
  '/push-subscribe',
  requireAuth,
  validateBody(pushSubscriptionSchema),
  asyncHandler(async (req, res) => {
    await ensureDeveloperUpdateSchema();
    const { endpoint, keys } = req.body as z.infer<typeof pushSubscriptionSchema>;
    const ua = String(req.header('user-agent') || '').slice(0, 250) || null;

    await execute(
      `INSERT INTO push_subscriptions (user_id, user_role, endpoint, p256dh, auth, user_agent)
       VALUES (?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE
         user_id = VALUES(user_id),
         user_role = VALUES(user_role),
         p256dh = VALUES(p256dh),
         auth = VALUES(auth),
         user_agent = VALUES(user_agent),
         updated_at = NOW()`,
      [req.user!.id, req.user!.role, endpoint, keys.p256dh, keys.auth, ua]
    );

    res.json({ subscribed: true });
  })
);

router.post(
  '/push-unsubscribe',
  requireAuth,
  asyncHandler(async (req, res) => {
    await ensureDeveloperUpdateSchema();
    const endpoint = typeof req.body?.endpoint === 'string' ? req.body.endpoint : '';
    if (endpoint) {
      await execute('DELETE FROM push_subscriptions WHERE endpoint = ? AND user_id = ?', [
        endpoint,
        req.user!.id,
      ]);
    }
    res.json({ subscribed: false });
  })
);

router.patch(
  '/:id/read',
  requireAuth,
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) throw new AppError(400, 'Invalid notification ID');

    await execute(
      `INSERT IGNORE INTO notification_reads (notification_id, user_id) VALUES (?, ?)`,
      [id, req.user!.id]
    );

    res.json({ message: 'Notification marked as read' });
  })
);

router.post(
  '/read-all',
  requireAuth,
  asyncHandler(async (req, res) => {
    await execute(
      `INSERT IGNORE INTO notification_reads (notification_id, user_id)
       SELECT n.id, ?
       FROM notifications n
       WHERE (n.target_role = 'ALL' OR n.target_role = ?)`,
      [req.user!.id, req.user!.role]
    );

    res.json({ message: 'All notifications marked as read' });
  })
);

router.post(
  '/announcement',
  requireAuth,
  requireRole('ADMIN'),
  validateBody(announcementSchema),
  asyncHandler(async (req, res) => {
    const data = req.body as z.infer<typeof announcementSchema>;

    const insertRes = await execute(
      `INSERT INTO notifications (type, title, message, severity, target_role, created_by)
       VALUES ('ANNOUNCEMENT', ?, ?, ?, ?, ?)`,
      [data.title, data.message, data.severity, data.targetRole, req.user!.id]
    );

    const notification = await queryOne('SELECT * FROM notifications WHERE id = ?', [
      insertRes.insertId,
    ]);

    await logActivity({
      userId: req.user!.id,
      username: req.user!.username,
      userRole: req.user!.role,
      actionType: 'ANNOUNCEMENT_POSTED',
      description: `Posted announcement "${data.title}" to ${data.targetRole}`,
      entityType: 'NOTIFICATION',
      entityId: insertRes.insertId,
      ipAddress: req.ip,
    });

    res.status(201).json({ notification });
  })
);

export default router;
