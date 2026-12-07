import { Router } from 'express';
import bcrypt from 'bcryptjs';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { env } from '../config/env.js';
import { execute, queryOne } from '../db/pool.js';
import { requireAuth, signAuthToken } from '../middleware/auth.js';
import { validateBody } from '../middleware/validate.js';
import { logActivity } from '../services/auditService.js';
import { UserRole } from '../types/index.js';
import { AppError, asyncHandler } from '../utils/errors.js';

const router = Router();

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: env.isTest ? 500 : 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many login attempts. Please try again in 15 minutes.' },
});

const loginSchema = z.object({
  username: z.string().trim().min(2, 'Username is required').max(60),
  password: z.string().min(4, 'Password is required').max(128),
});

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, 'Current password is required'),
  newPassword: z.string().min(8, 'New password must be at least 8 characters').max(128),
});

function parseUnits(raw: unknown): string[] {
  if (Array.isArray(raw)) return raw.map(String);
  if (typeof raw === 'string') {
    try {
      const p = JSON.parse(raw);
      if (Array.isArray(p)) return p.map(String);
    } catch {
      // fallback
    }
  }
  return ['pcs', 'box', 'pack', 'dozen', 'ream', 'set', 'roll'];
}

router.post(
  '/login',
  loginLimiter,
  validateBody(loginSchema),
  asyncHandler(async (req, res) => {
    const { username, password } = req.body as z.infer<typeof loginSchema>;

    const userRow = await queryOne<{
      id: number;
      username: string;
      name: string;
      email: string | null;
      phone: string | null;
      password_hash: string;
      is_active: number | boolean;
      role_name: UserRole;
    }>(
      `SELECT u.id, u.username, u.name, u.email, u.phone, u.password_hash, u.is_active, r.name AS role_name
       FROM users u
       JOIN roles r ON r.id = u.role_id
       WHERE LOWER(u.username) = LOWER(?)`,
      [username]
    );

    if (!userRow) {
      throw new AppError(401, 'Invalid username or password', 'INVALID_CREDENTIALS');
    }

    if (!userRow.is_active) {
      throw new AppError(403, 'Your account is deactivated. Please contact the shop owner.', 'ACCOUNT_DEACTIVATED');
    }

    const matches = await bcrypt.compare(password, userRow.password_hash);
    if (!matches) {
      throw new AppError(401, 'Invalid username or password', 'INVALID_CREDENTIALS');
    }

    await execute('UPDATE users SET last_login_at = NOW(), updated_at = NOW() WHERE id = ?', [userRow.id]);

    const authUser = {
      id: userRow.id,
      username: userRow.username,
      name: userRow.name,
      role: userRow.role_name,
    };

    const token = signAuthToken(authUser);

    await logActivity({
      userId: userRow.id,
      username: userRow.username,
      userRole: userRow.role_name,
      actionType: 'LOGIN',
      description: `${userRow.name} (${userRow.role_name}) logged into AL QASR`,
      entityType: 'USER',
      entityId: userRow.id,
      ipAddress: req.ip,
    });

    res.cookie('al_qasr_token', token, {
      httpOnly: true,
      sameSite: 'lax',
      secure: env.isProd,
      maxAge: 12 * 60 * 60 * 1000,
    });

    const settingsRow = await queryOne<Record<string, unknown>>(
      `SELECT shop_name, address, phone, default_min_stock, currency_symbol, units_list, daily_count_reminder_time
       FROM shop_settings WHERE id = 1`
    );

    res.json({
      token,
      user: {
        id: userRow.id,
        username: userRow.username,
        name: userRow.name,
        email: userRow.email,
        phone: userRow.phone,
        role: userRow.role_name,
      },
      shopSettings: settingsRow
        ? { ...settingsRow, units_list: parseUnits(settingsRow.units_list) }
        : null,
    });
  })
);

router.post(
  '/logout',
  requireAuth,
  asyncHandler(async (req, res) => {
    await logActivity({
      userId: req.user!.id,
      username: req.user!.username,
      userRole: req.user!.role,
      actionType: 'LOGOUT',
      description: `${req.user!.name} logged out`,
      entityType: 'USER',
      entityId: req.user!.id,
      ipAddress: req.ip,
    });

    res.clearCookie('al_qasr_token', {
      httpOnly: true,
      sameSite: 'lax',
      secure: env.isProd,
    });

    res.json({ message: 'Logged out successfully' });
  })
);

router.get(
  '/me',
  requireAuth,
  asyncHandler(async (req, res) => {
    const userRow = await queryOne<Record<string, unknown>>(
      `SELECT u.id, u.username, u.name, u.email, u.phone, u.is_active, u.last_login_at, u.created_at, r.name AS role
       FROM users u
       JOIN roles r ON r.id = u.role_id
       WHERE u.id = ?`,
      [req.user!.id]
    );

    const settingsRow = await queryOne<Record<string, unknown>>(
      `SELECT shop_name, address, phone, default_min_stock, currency_symbol, units_list, daily_count_reminder_time
       FROM shop_settings WHERE id = 1`
    );

    res.json({
      user: userRow ? { ...userRow, is_active: Boolean(userRow.is_active) } : null,
      shopSettings: settingsRow
        ? { ...settingsRow, units_list: parseUnits(settingsRow.units_list) }
        : null,
    });
  })
);

router.post(
  '/change-password',
  requireAuth,
  validateBody(changePasswordSchema),
  asyncHandler(async (req, res) => {
    const { currentPassword, newPassword } = req.body as z.infer<typeof changePasswordSchema>;

    const userRow = await queryOne<{ password_hash: string }>(
      'SELECT password_hash FROM users WHERE id = ?',
      [req.user!.id]
    );

    if (!userRow) {
      throw new AppError(404, 'User not found');
    }

    const ok = await bcrypt.compare(currentPassword, userRow.password_hash);
    if (!ok) {
      throw new AppError(400, 'Current password is incorrect');
    }

    const newHash = await bcrypt.hash(newPassword, 10);
    await execute('UPDATE users SET password_hash = ?, updated_at = NOW() WHERE id = ?', [
      newHash,
      req.user!.id,
    ]);

    await logActivity({
      userId: req.user!.id,
      username: req.user!.username,
      userRole: req.user!.role,
      actionType: 'PASSWORD_CHANGED',
      description: `${req.user!.name} updated their password`,
      entityType: 'USER',
      entityId: req.user!.id,
      ipAddress: req.ip,
    });

    res.json({ message: 'Password updated successfully' });
  })
);

export default router;
