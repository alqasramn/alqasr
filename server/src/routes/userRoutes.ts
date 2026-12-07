import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { execute, query, queryOne } from '../db/pool.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { validateBody } from '../middleware/validate.js';
import { logActivity } from '../services/auditService.js';
import { AppError, asyncHandler } from '../utils/errors.js';

const router = Router();

const createStaffSchema = z.object({
  name: z.string().trim().min(2, 'Full name is required').max(120),
  username: z
    .string()
    .trim()
    .min(3, 'Username must be at least 3 characters')
    .max(60)
    .regex(/^[a-zA-Z0-9_.-]+$/, 'Username can only contain letters, numbers, dots, underscores, or hyphens'),
  password: z.string().min(8, 'Initial password must be at least 8 characters').max(128),
  email: z.string().trim().email('Invalid email').optional().nullable().or(z.literal('')),
  phone: z.string().trim().max(30).optional().nullable(),
});

const updateStaffSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  username: z
    .string()
    .trim()
    .min(3, 'Username must be at least 3 characters')
    .max(60)
    .regex(/^[a-zA-Z0-9_.-]+$/, 'Username can only contain letters, numbers, dots, underscores, or hyphens')
    .optional(),
  email: z.string().trim().email().optional().nullable().or(z.literal('')),
  phone: z.string().trim().max(30).optional().nullable(),
});

const resetPasswordSchema = z.object({
  newPassword: z.string().min(8, 'Password must be at least 8 characters').max(128),
});

router.use(requireAuth, requireRole('ADMIN'));

router.get(
  '/staff',
  asyncHandler(async (_req, res) => {
    const rows = await query<Record<string, unknown>>(
      `SELECT u.id, u.name, u.username, u.email, u.phone, u.is_active, u.last_login_at, u.created_at,
              COALESCE((SELECT COUNT(*) FROM stock_movements sm WHERE sm.user_id = u.id), 0) AS stock_updates_count,
              COALESCE((SELECT COUNT(*) FROM stock_movements sm WHERE sm.user_id = u.id AND DATE(sm.created_at) = CURDATE()), 0) AS today_updates_count,
              COALESCE((SELECT COUNT(*) FROM daily_counts dc WHERE dc.counted_by = u.id AND dc.status = 'SUBMITTED'), 0) AS daily_counts_done
       FROM users u
       JOIN roles r ON r.id = u.role_id
       WHERE r.name = 'STAFF'
       ORDER BY u.created_at DESC`
    );

    res.json({
      staff: rows.map((r) => ({ ...r, is_active: Boolean(r.is_active) })),
    });
  })
);

router.post(
  '/staff',
  validateBody(createStaffSchema),
  asyncHandler(async (req, res) => {
    const data = req.body as z.infer<typeof createStaffSchema>;

    const dupUser = await queryOne('SELECT id FROM users WHERE LOWER(username) = LOWER(?)', [
      data.username,
    ]);
    if (dupUser) {
      throw new AppError(409, `Username "${data.username}" is already taken`);
    }

    const email = data.email && data.email.trim() ? data.email.trim() : null;
    if (email) {
      const dupEmail = await queryOne('SELECT id FROM users WHERE LOWER(email) = LOWER(?)', [email]);
      if (dupEmail) {
        throw new AppError(409, `Email "${email}" is already in use`);
      }
    }

    const roleRow = await queryOne<{ id: number }>("SELECT id FROM roles WHERE name = 'STAFF'");
    if (!roleRow) throw new AppError(500, 'STAFF role not configured');

    const hash = await bcrypt.hash(data.password, 10);
    const insertRes = await execute(
      `INSERT INTO users (role_id, name, username, email, phone, password_hash, is_active)
       VALUES (?, ?, ?, ?, ?, ?, 1)`,
      [roleRow.id, data.name, data.username, email, data.phone || null, hash]
    );

    const staffMember = (await queryOne<Record<string, unknown>>(
      `SELECT id, name, username, email, phone, is_active, created_at FROM users WHERE id = ?`,
      [insertRes.insertId]
    ))!;

    await logActivity({
      userId: req.user!.id,
      username: req.user!.username,
      userRole: req.user!.role,
      actionType: 'STAFF_CREATED',
      description: `Created staff account "${staffMember.name}" (@${staffMember.username})`,
      entityType: 'USER',
      entityId: insertRes.insertId,
      ipAddress: req.ip,
    });

    res.status(201).json({
      staff: { ...staffMember, is_active: Boolean(staffMember.is_active) },
    });
  })
);

router.patch(
  '/staff/:id',
  validateBody(updateStaffSchema),
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) throw new AppError(400, 'Invalid staff ID');
    const data = req.body as z.infer<typeof updateStaffSchema>;

    const existing = await queryOne<Record<string, unknown>>(
      `SELECT u.* FROM users u JOIN roles r ON r.id = u.role_id WHERE u.id = ? AND r.name = 'STAFF'`,
      [id]
    );
    if (!existing) throw new AppError(404, 'Staff account not found');

    const nextEmail =
      data.email !== undefined ? data.email?.trim() || null : (existing.email as string | null);
    if (nextEmail && nextEmail !== existing.email) {
      const dupEmail = await queryOne(
        'SELECT id FROM users WHERE LOWER(email) = LOWER(?) AND id <> ?',
        [nextEmail, id]
      );
      if (dupEmail) throw new AppError(409, 'Email is already in use');
    }

    const nextName = data.name ?? existing.name;
    const nextUsername = data.username ?? String(existing.username);
    if (nextUsername.toLowerCase() !== String(existing.username).toLowerCase()) {
      const dupUsername = await queryOne(
        'SELECT id FROM users WHERE LOWER(username) = LOWER(?) AND id <> ?',
        [nextUsername, id]
      );
      if (dupUsername) throw new AppError(409, `Username "${nextUsername}" is already taken`);
    }

    const nextPhone = data.phone !== undefined ? data.phone || null : existing.phone;

    await execute(
      `UPDATE users SET name = ?, username = ?, email = ?, phone = ?, updated_at = NOW() WHERE id = ?`,
      [nextName, nextUsername, nextEmail, nextPhone, id]
    );

    const updated = (await queryOne<Record<string, unknown>>(
      `SELECT id, name, username, email, phone, is_active, last_login_at, created_at FROM users WHERE id = ?`,
      [id]
    ))!;

    await logActivity({
      userId: req.user!.id,
      username: req.user!.username,
      userRole: req.user!.role,
      actionType: 'STAFF_UPDATED',
      description: `Updated details for staff @${updated.username}`,
      entityType: 'USER',
      entityId: id,
      ipAddress: req.ip,
    });

    res.json({ staff: { ...updated, is_active: Boolean(updated.is_active) } });
  })
);

router.patch(
  '/staff/:id/status',
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) throw new AppError(400, 'Invalid staff ID');

    const schema = z.object({ isActive: z.boolean() });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) throw new AppError(400, 'isActive boolean is required');

    const existing = await queryOne<{ id: number; username: string }>(
      `SELECT u.id, u.username FROM users u JOIN roles r ON r.id = u.role_id WHERE u.id = ? AND r.name = 'STAFF'`,
      [id]
    );
    if (!existing) throw new AppError(404, 'Staff account not found');

    await execute('UPDATE users SET is_active = ?, updated_at = NOW() WHERE id = ?', [
      parsed.data.isActive ? 1 : 0,
      id,
    ]);

    const s = (await queryOne<Record<string, unknown>>(
      'SELECT id, name, username, is_active FROM users WHERE id = ?',
      [id]
    ))!;

    await logActivity({
      userId: req.user!.id,
      username: req.user!.username,
      userRole: req.user!.role,
      actionType: s.is_active ? 'STAFF_ACTIVATED' : 'STAFF_DEACTIVATED',
      description: `${s.is_active ? 'Activated' : 'Deactivated'} staff account @${s.username}`,
      entityType: 'USER',
      entityId: id,
      ipAddress: req.ip,
    });

    res.json({ staff: { ...s, is_active: Boolean(s.is_active) } });
  })
);

router.post(
  '/staff/:id/reset-password',
  validateBody(resetPasswordSchema),
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) throw new AppError(400, 'Invalid staff ID');

    const existing = await queryOne<{ id: number; username: string }>(
      `SELECT u.id, u.username FROM users u JOIN roles r ON r.id = u.role_id WHERE u.id = ? AND r.name = 'STAFF'`,
      [id]
    );
    if (!existing) throw new AppError(404, 'Staff account not found');

    const { newPassword } = req.body as z.infer<typeof resetPasswordSchema>;
    const hash = await bcrypt.hash(newPassword, 10);

    await execute('UPDATE users SET password_hash = ?, updated_at = NOW() WHERE id = ?', [hash, id]);

    await logActivity({
      userId: req.user!.id,
      username: req.user!.username,
      userRole: req.user!.role,
      actionType: 'STAFF_PASSWORD_RESET',
      description: `Reset password for staff @${existing.username}`,
      entityType: 'USER',
      entityId: id,
      ipAddress: req.ip,
    });

    res.json({ message: 'Staff password reset successfully' });
  })
);

router.get(
  '/staff/:id/activity',
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) throw new AppError(400, 'Invalid staff ID');

    const staffMember = await queryOne<Record<string, unknown>>(
      `SELECT u.id, u.name, u.username, u.email, u.phone, u.is_active, u.last_login_at, u.created_at,
              COALESCE((SELECT COUNT(*) FROM stock_movements sm WHERE sm.user_id = u.id), 0) AS stock_updates_count,
              COALESCE((SELECT COUNT(*) FROM daily_counts dc WHERE dc.counted_by = u.id AND dc.status = 'SUBMITTED'), 0) AS daily_counts_done
       FROM users u JOIN roles r ON r.id = u.role_id
       WHERE u.id = ? AND r.name = 'STAFF'`,
      [id]
    );
    if (!staffMember) throw new AppError(404, 'Staff account not found');

    const [recentMovements, recentCounts] = await Promise.all([
      query(
        `SELECT sm.*, p.name AS product_name, p.unit
         FROM stock_movements sm
         JOIN products p ON p.id = sm.product_id
         WHERE sm.user_id = ?
         ORDER BY sm.created_at DESC, sm.id DESC
         LIMIT 25`,
        [id]
      ),
      query(
        `SELECT id, DATE_FORMAT(count_date, '%Y-%m-%d') AS count_date, status, submitted_at
         FROM daily_counts
         WHERE counted_by = ?
         ORDER BY count_date DESC
         LIMIT 20`,
        [id]
      ),
    ]);

    res.json({
      staff: { ...staffMember, is_active: Boolean(staffMember.is_active) },
      recentMovements,
      recentCounts,
    });
  })
);

router.delete(
  '/staff/:id',
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) throw new AppError(400, 'Invalid staff ID');

    const existing = await queryOne<{ id: number; name: string; username: string }>(
      `SELECT u.id, u.name, u.username
       FROM users u JOIN roles r ON r.id = u.role_id
       WHERE u.id = ? AND r.name = 'STAFF'`,
      [id]
    );
    if (!existing) throw new AppError(404, 'Staff account not found');

    const refs = await queryOne<{ mov_cnt: number; count_cnt: number }>(
      `SELECT
         (SELECT COUNT(*) FROM stock_movements WHERE user_id = ?) AS mov_cnt,
         (SELECT COUNT(*) FROM daily_counts WHERE counted_by = ?) AS count_cnt`,
      [id, id]
    );

    if ((refs?.mov_cnt || 0) > 0 || (refs?.count_cnt || 0) > 0) {
      await execute('UPDATE users SET is_active = 0, updated_at = NOW() WHERE id = ?', [id]);
      await logActivity({
        userId: req.user!.id,
        username: req.user!.username,
        userRole: req.user!.role,
        actionType: 'STAFF_DEACTIVATED',
        description: `Deactivated staff "${existing.name}" (@${existing.username}) instead of deleting to preserve stock/count history`,
        entityType: 'USER',
        entityId: id,
        ipAddress: req.ip,
      });

      res.json({
        deleted: false,
        deactivated: true,
        message: `Staff "${existing.name}" has stock movement or daily count history and was deactivated instead of deleted to preserve audit records.`,
      });
      return;
    }

    await execute('DELETE FROM users WHERE id = ?', [id]);
    await logActivity({
      userId: req.user!.id,
      username: req.user!.username,
      userRole: req.user!.role,
      actionType: 'STAFF_DELETED',
      description: `Deleted unused staff account "${existing.name}" (@${existing.username})`,
      entityType: 'USER',
      entityId: id,
      ipAddress: req.ip,
    });

    res.json({
      deleted: true,
      deactivated: false,
      message: `Staff account "${existing.name}" deleted permanently`,
    });
  })
);

export default router;
