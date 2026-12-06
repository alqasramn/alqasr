import { Router } from 'express';
import { query } from '../db/pool.js';
import { requireAuth } from '../middleware/auth.js';
import { asyncHandler } from '../utils/errors.js';

const router = Router();

router.get(
  '/',
  requireAuth,
  asyncHandler(async (req, res) => {
    const userIdFilter = req.query.userId ? Number(req.query.userId) : null;
    const actionType = typeof req.query.actionType === 'string' ? req.query.actionType : null;
    const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
    const fromDate = typeof req.query.fromDate === 'string' ? req.query.fromDate : null;
    const toDate = typeof req.query.toDate === 'string' ? req.query.toDate : null;
    const limit = Math.min(Number(req.query.limit || 100), 500);

    const conditions: string[] = [];
    const params: unknown[] = [];

    if (req.user!.role === 'SALESMAN') {
      params.push(req.user!.id);
      conditions.push('user_id = ?');
    } else if (userIdFilter && Number.isInteger(userIdFilter)) {
      params.push(userIdFilter);
      conditions.push('user_id = ?');
    }

    if (actionType && actionType !== 'ALL') {
      params.push(actionType);
      conditions.push('action_type = ?');
    }

    if (search) {
      const pattern = `%${search}%`;
      params.push(pattern, pattern);
      conditions.push(`(LOWER(description) LIKE LOWER(?) OR LOWER(COALESCE(username, '')) LIKE LOWER(?))`);
    }

    if (fromDate) {
      params.push(fromDate);
      conditions.push('created_at >= CAST(? AS DATE)');
    }

    if (toDate) {
      params.push(toDate);
      conditions.push('created_at < DATE_ADD(CAST(? AS DATE), INTERVAL 1 DAY)');
    }

    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    params.push(limit);

    const logs = await query(
      `SELECT id, user_id, username, user_role, action_type, description, entity_type, entity_id, metadata, created_at
       FROM activity_logs
       ${where}
       ORDER BY created_at DESC, id DESC
       LIMIT ?`,
      params
    );

    res.json({ logs });
  })
);

export default router;
