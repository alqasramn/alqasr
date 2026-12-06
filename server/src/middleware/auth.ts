import { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { queryOne } from '../db/pool.js';
import { AuthUser, UserRole } from '../types/index.js';
import { AppError } from '../utils/errors.js';

interface JwtPayload {
  sub: string;
  role: UserRole;
}

export function signAuthToken(user: AuthUser): string {
  return jwt.sign(
    { sub: String(user.id), role: user.role },
    env.jwtSecret,
    { expiresIn: env.jwtExpiresIn as jwt.SignOptions['expiresIn'] }
  );
}

export async function requireAuth(req: Request, _res: Response, next: NextFunction): Promise<void> {
  try {
    let token: string | undefined;

    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith('Bearer ')) {
      token = authHeader.slice(7).trim();
    } else if (req.cookies && typeof req.cookies.al_qasr_token === 'string') {
      token = req.cookies.al_qasr_token;
    }

    if (!token) {
      throw new AppError(401, 'Authentication required', 'UNAUTHORIZED');
    }

    let decoded: JwtPayload;
    try {
      decoded = jwt.verify(token, env.jwtSecret) as JwtPayload;
    } catch {
      throw new AppError(401, 'Invalid or expired session token', 'INVALID_TOKEN');
    }

    const userId = Number(decoded.sub);
    if (!Number.isInteger(userId) || userId <= 0) {
      throw new AppError(401, 'Invalid user session', 'INVALID_TOKEN');
    }

    const row = await queryOne<{
      id: number;
      username: string;
      name: string;
      is_active: number | boolean;
      role_name: UserRole;
    }>(
      `SELECT u.id, u.username, u.name, u.is_active, r.name AS role_name
       FROM users u
       JOIN roles r ON r.id = u.role_id
       WHERE u.id = ?`,
      [userId]
    );

    if (!row) {
      throw new AppError(401, 'Account not found', 'UNAUTHORIZED');
    }

    if (!row.is_active) {
      throw new AppError(403, 'Account has been deactivated. Contact Shop Owner.', 'ACCOUNT_DEACTIVATED');
    }

    req.user = {
      id: row.id,
      username: row.username,
      name: row.name,
      role: row.role_name,
    };

    next();
  } catch (err) {
    next(err);
  }
}

export function requireRole(...allowedRoles: UserRole[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.user) {
      next(new AppError(401, 'Authentication required', 'UNAUTHORIZED'));
      return;
    }
    if (!allowedRoles.includes(req.user.role)) {
      next(new AppError(403, 'You do not have permission to perform this action', 'FORBIDDEN'));
      return;
    }
    next();
  };
}
