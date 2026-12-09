import crypto from 'crypto';
import { NextFunction, Request, Response, Router } from 'express';
import multer from 'multer';
import path from 'path';
import { z } from 'zod';
import { env } from '../config/env.js';
import { execute, query, queryOne, withTransaction } from '../db/pool.js';
import { logActivity } from '../services/auditService.js';
import { ensureDeveloperUpdateSchema } from '../services/developerSchema.js';
import { isWebPushConfigured, sendPushToAudience } from '../services/pushService.js';
import { AppError, asyncHandler } from '../utils/errors.js';

const router = Router();

const MAX_ATTACHMENT_BYTES = Math.floor(3.5 * 1024 * 1024); // Safe inside Vercel 4.5 MB limit
const ALLOWED_MIME_TYPES = new Set([
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
]);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_ATTACHMENT_BYTES },
  fileFilter: (_req, file, cb) => {
    if (ALLOWED_MIME_TYPES.has(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new AppError(400, 'Only PDF, JPG, PNG, WEBP, or GIF files are allowed'));
    }
  },
});

const createDeveloperUpdateSchema = z.object({
  title: z.string().trim().min(2, 'Title is required').max(200),
  message: z.string().trim().min(2, 'Message is required').max(2000),
  targetRole: z.enum(['ALL', 'ADMIN', 'STAFF']).default('ALL'),
  severity: z.enum(['INFO', 'WARNING', 'SUCCESS']).default('INFO'),
  isManual: z.union([z.boolean(), z.string()]).optional(),
});

function sha256(value: string): Buffer {
  return crypto.createHash('sha256').update(value, 'utf8').digest();
}

function requireDeveloperSecret(req: Request, _res: Response, next: NextFunction): void {
  if (!env.developerSecret) {
    throw new AppError(
      503,
      'DEVELOPER_SECRET is not configured on the server environment variables'
    );
  }
  const provided = req.header('x-developer-secret') || '';
  if (!provided || !crypto.timingSafeEqual(sha256(provided), sha256(env.developerSecret))) {
    throw new AppError(401, 'Invalid developer passcode');
  }
  next();
}

router.use(requireDeveloperSecret);

router.post(
  '/verify',
  asyncHandler(async (_req, res) => {
    await ensureDeveloperUpdateSchema();
    res.json({
      ok: true,
      pushConfigured: isWebPushConfigured(),
    });
  })
);

router.get(
  '/notifications',
  asyncHandler(async (_req, res) => {
    await ensureDeveloperUpdateSchema();

    const [rows, subCountRow] = await Promise.all([
      query<Record<string, unknown>>(
        `SELECT n.id, n.type, n.title, n.message, n.severity, n.target_role,
                n.attachment_id, n.is_manual, n.created_at,
                na.file_name AS attachment_name, na.mime_type AS attachment_mime, na.file_size AS attachment_size
         FROM notifications n
         LEFT JOIN notification_attachments na ON na.id = n.attachment_id
         WHERE n.type IN ('APP_UPDATE', 'USER_MANUAL')
         ORDER BY n.created_at DESC, n.id DESC
         LIMIT 100`
      ),
      queryOne<{ cnt: number }>('SELECT COUNT(*) AS cnt FROM push_subscriptions'),
    ]);

    res.json({
      notifications: rows.map((r) => ({
        ...r,
        is_manual: Boolean(r.is_manual),
      })),
      pushConfigured: isWebPushConfigured(),
      pushSubscribers: Number(subCountRow?.cnt || 0),
    });
  })
);

router.post(
  '/notifications',
  upload.single('file'),
  asyncHandler(async (req, res) => {
    await ensureDeveloperUpdateSchema();

    const parsed = createDeveloperUpdateSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new AppError(400, parsed.error.issues[0]?.message || 'Validation failed');
    }

    const data = parsed.data;
    const isManual = data.isManual === true || data.isManual === 'true';
    const notifType = isManual ? 'USER_MANUAL' : 'APP_UPDATE';
    const file = req.file;

    const created = await withTransaction(async (db) => {
      let attachmentId: number | null = null;

      if (file) {
        const cleanName = path.basename(file.originalname || 'attachment').slice(0, 240);
        const attRes = await db.execute(
          `INSERT INTO notification_attachments (
            file_name, mime_type, file_size, file_data, is_manual, title, target_role
          ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [cleanName, file.mimetype, file.size, file.buffer, isManual ? 1 : 0, data.title, data.targetRole]
        );
        attachmentId = attRes.insertId;
      }

      const notifRes = await db.execute(
        `INSERT INTO notifications (
          type, title, message, severity, entity_type, entity_id, target_role, attachment_id, is_manual, created_by
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)`,
        [
          notifType,
          data.title,
          data.message,
          data.severity,
          attachmentId ? 'ATTACHMENT' : 'SYSTEM',
          attachmentId ? String(attachmentId) : null,
          data.targetRole,
          attachmentId,
          isManual ? 1 : 0,
        ]
      );

      return db.queryOne<Record<string, unknown>>(
        `SELECT n.id, n.type, n.title, n.message, n.severity, n.target_role,
                n.attachment_id, n.is_manual, n.created_at,
                na.file_name AS attachment_name, na.mime_type AS attachment_mime, na.file_size AS attachment_size
         FROM notifications n
         LEFT JOIN notification_attachments na ON na.id = n.attachment_id
         WHERE n.id = ?`,
        [notifRes.insertId]
      );
    });

    await logActivity({
      userId: null,
      username: 'developer',
      userRole: 'DEVELOPER',
      actionType: 'APP_UPDATE_PUBLISHED',
      description: `Developer sent ${isManual ? 'user manual' : 'update'} "${data.title}" to ${data.targetRole}`,
      entityType: 'NOTIFICATION',
      entityId: created?.id as number | undefined,
      ipAddress: req.ip,
    });

    const pushResult = await sendPushToAudience({
      targetRole: data.targetRole,
      title: data.title,
      body: data.message,
      url: '/notifications',
    });

    res.status(201).json({
      notification: created ? { ...created, is_manual: Boolean(created.is_manual) } : null,
      push: pushResult,
    });
  })
);

router.get(
  '/attachments/:id',
  asyncHandler(async (req, res) => {
    await ensureDeveloperUpdateSchema();

    const id = Number(req.params.id);
    if (!Number.isInteger(id)) throw new AppError(400, 'Invalid attachment ID');

    const att = await queryOne<{
      file_name: string;
      mime_type: string;
      file_data: Buffer;
    }>('SELECT file_name, mime_type, file_data FROM notification_attachments WHERE id = ?', [id]);
    if (!att) throw new AppError(404, 'Attachment not found');

    const safeName = path.basename(att.file_name).replace(/["\r\n]/g, '_');
    const disposition = req.query.download === '1' ? 'attachment' : 'inline';
    res.setHeader('Content-Type', att.mime_type);
    res.setHeader('Content-Disposition', `${disposition}; filename="${safeName}"`);
    res.send(att.file_data);
  })
);

router.delete(
  '/notifications/:id',
  asyncHandler(async (req, res) => {
    await ensureDeveloperUpdateSchema();

    const id = Number(req.params.id);
    if (!Number.isInteger(id)) throw new AppError(400, 'Invalid notification ID');

    const existing = await queryOne<{ id: number; title: string; attachment_id: number | null }>(
      `SELECT id, title, attachment_id
       FROM notifications
       WHERE id = ? AND type IN ('APP_UPDATE', 'USER_MANUAL')`,
      [id]
    );
    if (!existing) throw new AppError(404, 'Developer notification not found');

    await execute('DELETE FROM notifications WHERE id = ?', [id]);
    if (existing.attachment_id) {
      await execute('DELETE FROM notification_attachments WHERE id = ?', [existing.attachment_id]);
    }

    res.json({ message: `Removed "${existing.title}"` });
  })
);

export default router;
