import { Router } from 'express';
import { queryOne } from '../db/pool.js';
import { requireAuth } from '../middleware/auth.js';
import { asyncHandler } from '../utils/errors.js';

const router = Router();

router.get(
  '/',
  requireAuth,
  asyncHandler(async (req, res) => {
    const userId = req.user!.id;
    const role = req.user!.role;

    const [
      prodRow,
      movRow,
      countRow,
      notifRow,
      unreadRow,
      userRow,
      settingsRow,
      actRow,
    ] = await Promise.all([
      queryOne<{ cnt: number; max_upd: string | null }>(
        `SELECT COUNT(*) AS cnt, MAX(updated_at) AS max_upd FROM products`
      ),
      queryOne<{ cnt: number; max_id: number }>(
        `SELECT COUNT(*) AS cnt, COALESCE(MAX(id), 0) AS max_id FROM stock_movements`
      ),
      queryOne<{ cnt: number; max_upd: string | null }>(
        `SELECT COUNT(*) AS cnt, MAX(updated_at) AS max_upd FROM daily_counts`
      ),
      queryOne<{ cnt: number; max_id: number; max_res: string | null }>(
        `SELECT COUNT(*) AS cnt, COALESCE(MAX(id), 0) AS max_id, MAX(resolved_at) AS max_res FROM notifications`
      ),
      queryOne<{ cnt: number }>(
        `SELECT COUNT(*) AS cnt
         FROM notifications n
         LEFT JOIN notification_reads nr ON nr.notification_id = n.id AND nr.user_id = ?
         WHERE (n.target_role = 'ALL' OR n.target_role = ?) AND nr.user_id IS NULL`,
        [userId, role]
      ),
      queryOne<{ cnt: number; max_upd: string | null }>(
        `SELECT COUNT(*) AS cnt, MAX(updated_at) AS max_upd FROM users`
      ),
      queryOne<{ max_upd: string | null }>(
        `SELECT MAX(updated_at) AS max_upd FROM shop_settings WHERE id = 1`
      ),
      queryOne<{ max_id: number }>(
        `SELECT COALESCE(MAX(id), 0) AS max_id FROM activity_logs`
      ),
    ]);

    res.json({
      versions: {
        products: `${prodRow?.cnt || 0}:${prodRow?.max_upd || ''}`,
        movements: `${movRow?.cnt || 0}:${movRow?.max_id || 0}`,
        counts: `${countRow?.cnt || 0}:${countRow?.max_upd || ''}`,
        notifications: `${notifRow?.cnt || 0}:${notifRow?.max_id || 0}:${notifRow?.max_res || ''}:${unreadRow?.cnt || 0}`,
        users: `${userRow?.cnt || 0}:${userRow?.max_upd || ''}`,
        settings: `${settingsRow?.max_upd || ''}`,
        activity: `${actRow?.max_id || 0}`,
      },
      unreadCount: Number(unreadRow?.cnt || 0),
    });
  })
);

export default router;
