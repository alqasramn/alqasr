import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { execute, query, queryOne } from '../db/pool.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { validateBody } from '../middleware/validate.js';
import { logActivity } from '../services/auditService.js';
import { AppError, asyncHandler } from '../utils/errors.js';

const router = Router();

const createSalesmanSchema = z.object({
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

const updateSalesmanSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  email: z.string().trim().email().optional().nullable().or(z.literal('')),
  phone: z.string().trim().max(30).optional().nullable(),
});

const resetPasswordSchema = z.object({
  newPassword: z.string().min(8, 'Password must be at least 8 characters').max(128),
});

router.use(requireAuth, requireRole('ADMIN'));

router.get(
  '/salesmen',
  asyncHandler(async (_req, res) => {
    const rows = await query<Record<string, unknown>>(
      `SELECT u.id, u.name, u.username, u.email, u.phone, u.is_active, u.last_login_at, u.created_at,
              COALESCE((
                SELECT SUM(s.total_amount)
                FROM sales s
                WHERE s.salesman_id = u.id AND DATE(s.created_at) = CURDATE()
              ), 0) AS today_sales_amount,
              COALESCE((
                SELECT COUNT(*)
                FROM sales s
                WHERE s.salesman_id = u.id AND DATE(s.created_at) = CURDATE()
              ), 0) AS today_transactions,
              COALESCE((
                SELECT SUM(s.total_amount)
                FROM sales s
                WHERE s.salesman_id = u.id
              ), 0) AS total_sales_amount,
              COALESCE((
                SELECT COUNT(*)
                FROM sales s
                WHERE s.salesman_id = u.id
              ), 0) AS total_transactions,
              COALESCE((
                SELECT COUNT(*)
                FROM stock_movements sm
                WHERE sm.user_id = u.id
              ), 0) AS stock_updates_count
       FROM users u
       JOIN roles r ON r.id = u.role_id
       WHERE r.name = 'SALESMAN'
       ORDER BY u.created_at DESC`
    );

    res.json({
      salesmen: rows.map((r) => ({ ...r, is_active: Boolean(r.is_active) })),
    });
  })
);

router.post(
  '/salesmen',
  validateBody(createSalesmanSchema),
  asyncHandler(async (req, res) => {
    const data = req.body as z.infer<typeof createSalesmanSchema>;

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

    const roleRow = await queryOne<{ id: number }>("SELECT id FROM roles WHERE name = 'SALESMAN'");
    if (!roleRow) throw new AppError(500, 'SALESMAN role not configured');

    const hash = await bcrypt.hash(data.password, 10);
    const insertRes = await execute(
      `INSERT INTO users (role_id, name, username, email, phone, password_hash, is_active)
       VALUES (?, ?, ?, ?, ?, ?, 1)`,
      [roleRow.id, data.name, data.username, email, data.phone || null, hash]
    );

    const salesman = (await queryOne<Record<string, unknown>>(
      `SELECT id, name, username, email, phone, is_active, created_at FROM users WHERE id = ?`,
      [insertRes.insertId]
    ))!;

    await logActivity({
      userId: req.user!.id,
      username: req.user!.username,
      userRole: req.user!.role,
      actionType: 'SALESMAN_CREATED',
      description: `Created salesman account "${salesman.name}" (@${salesman.username})`,
      entityType: 'USER',
      entityId: insertRes.insertId,
      ipAddress: req.ip,
    });

    res.status(201).json({ salesman: { ...salesman, is_active: Boolean(salesman.is_active) } });
  })
);

router.patch(
  '/salesmen/:id',
  validateBody(updateSalesmanSchema),
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) throw new AppError(400, 'Invalid salesman ID');
    const data = req.body as z.infer<typeof updateSalesmanSchema>;

    const existing = await queryOne<Record<string, unknown>>(
      `SELECT u.* FROM users u JOIN roles r ON r.id = u.role_id WHERE u.id = ? AND r.name = 'SALESMAN'`,
      [id]
    );
    if (!existing) throw new AppError(404, 'Salesman account not found');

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
    const nextPhone = data.phone !== undefined ? data.phone || null : existing.phone;

    await execute(
      `UPDATE users SET name = ?, email = ?, phone = ?, updated_at = NOW() WHERE id = ?`,
      [nextName, nextEmail, nextPhone, id]
    );

    const updated = (await queryOne<Record<string, unknown>>(
      `SELECT id, name, username, email, phone, is_active, last_login_at, created_at FROM users WHERE id = ?`,
      [id]
    ))!;

    await logActivity({
      userId: req.user!.id,
      username: req.user!.username,
      userRole: req.user!.role,
      actionType: 'SALESMAN_UPDATED',
      description: `Updated details for salesman @${updated.username}`,
      entityType: 'USER',
      entityId: id,
      ipAddress: req.ip,
    });

    res.json({ salesman: { ...updated, is_active: Boolean(updated.is_active) } });
  })
);

router.patch(
  '/salesmen/:id/status',
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) throw new AppError(400, 'Invalid salesman ID');

    const schema = z.object({ isActive: z.boolean() });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) throw new AppError(400, 'isActive boolean is required');

    const existing = await queryOne<{ id: number; username: string }>(
      `SELECT u.id, u.username FROM users u JOIN roles r ON r.id = u.role_id WHERE u.id = ? AND r.name = 'SALESMAN'`,
      [id]
    );
    if (!existing) throw new AppError(404, 'Salesman account not found');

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
      actionType: s.is_active ? 'SALESMAN_ACTIVATED' : 'SALESMAN_DEACTIVATED',
      description: `${s.is_active ? 'Activated' : 'Deactivated'} salesman account @${s.username}`,
      entityType: 'USER',
      entityId: id,
      ipAddress: req.ip,
    });

    res.json({ salesman: { ...s, is_active: Boolean(s.is_active) } });
  })
);

router.post(
  '/salesmen/:id/reset-password',
  validateBody(resetPasswordSchema),
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) throw new AppError(400, 'Invalid salesman ID');

    const existing = await queryOne<{ id: number; username: string }>(
      `SELECT u.id, u.username FROM users u JOIN roles r ON r.id = u.role_id WHERE u.id = ? AND r.name = 'SALESMAN'`,
      [id]
    );
    if (!existing) throw new AppError(404, 'Salesman account not found');

    const { newPassword } = req.body as z.infer<typeof resetPasswordSchema>;
    const hash = await bcrypt.hash(newPassword, 10);

    await execute('UPDATE users SET password_hash = ?, updated_at = NOW() WHERE id = ?', [hash, id]);

    await logActivity({
      userId: req.user!.id,
      username: req.user!.username,
      userRole: req.user!.role,
      actionType: 'SALESMAN_PASSWORD_RESET',
      description: `Reset password for salesman @${existing.username}`,
      entityType: 'USER',
      entityId: id,
      ipAddress: req.ip,
    });

    res.json({ message: 'Salesman password reset successfully' });
  })
);

router.get(
  '/salesmen/:id/performance',
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) throw new AppError(400, 'Invalid salesman ID');

    const salesman = await queryOne<Record<string, unknown>>(
      `SELECT u.id, u.name, u.username, u.email, u.phone, u.is_active, u.last_login_at, u.created_at
       FROM users u JOIN roles r ON r.id = u.role_id
       WHERE u.id = ? AND r.name = 'SALESMAN'`,
      [id]
    );
    if (!salesman) throw new AppError(404, 'Salesman account not found');

    const [dailySales, recentSales, stockUpdates, activities] = await Promise.all([
      query(
        `SELECT DATE(created_at) AS date,
                COUNT(*) AS transactions,
                COALESCE(SUM(total_amount), 0) AS revenue
         FROM sales
         WHERE salesman_id = ? AND created_at >= DATE_SUB(CURDATE(), INTERVAL 14 DAY)
         GROUP BY DATE(created_at)
         ORDER BY date ASC`,
        [id]
      ),
      query(
        `SELECT id, invoice_number, customer_name, total_amount, payment_method, status, created_at
         FROM sales
         WHERE salesman_id = ?
         ORDER BY created_at DESC
         LIMIT 20`,
        [id]
      ),
      query(
        `SELECT sm.*, p.name AS product_name, p.product_code
         FROM stock_movements sm
         JOIN products p ON p.id = sm.product_id
         WHERE sm.user_id = ?
         ORDER BY sm.created_at DESC
         LIMIT 20`,
        [id]
      ),
      query(`SELECT * FROM activity_logs WHERE user_id = ? ORDER BY created_at DESC LIMIT 30`, [id]),
    ]);

    res.json({
      salesman: { ...salesman, is_active: Boolean(salesman.is_active) },
      dailySales,
      recentSales,
      stockUpdates,
      activities,
    });
  })
);

export default router;
