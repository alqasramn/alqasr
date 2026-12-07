import { Router } from 'express';
import { z } from 'zod';
import { execute, query, queryOne } from '../db/pool.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { validateBody } from '../middleware/validate.js';
import { logActivity } from '../services/auditService.js';
import { checkAndCreateDailyCountReminder } from '../services/dailyCountReminderService.js';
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
    await checkAndCreateDailyCountReminder();

    const role = req.user!.role;
    const userId = req.user!.id;
    const onlyUnread = req.query.unread === 'true';

    const rows = await query<Record<string, unknown>>(
      `SELECT n.*, (CASE WHEN nr.user_id IS NOT NULL THEN 1 ELSE 0 END) AS is_read
       FROM notifications n
       LEFT JOIN notification_reads nr ON nr.notification_id = n.id AND nr.user_id = ?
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
      })),
      unreadCount: Number(unreadRow?.cnt || 0),
    });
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
