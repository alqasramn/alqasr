import { execute, queryOne } from '../db/pool.js';

/**
 * Checks if today's daily stock count is still pending past the configured reminder time.
 * Generates at most ONE DAILY_COUNT_REMINDER notification per server date (for ADMIN and STAFF).
 */
export async function checkAndCreateDailyCountReminder(nowOverride?: Date): Promise<boolean> {
  const settings = await queryOne<{ daily_count_reminder_time: string }>(
    'SELECT daily_count_reminder_time FROM shop_settings WHERE id = 1'
  );
  const reminderTime = settings?.daily_count_reminder_time || '18:00';
  const [remHourStr, remMinStr] = reminderTime.split(':');
  const remMinutes = Number(remHourStr) * 60 + Number(remMinStr || 0);

  const serverTimeRow = await queryOne<{ today_ymd: string; cur_hhmm: string }>(
    `SELECT DATE_FORMAT(CURDATE(), '%Y-%m-%d') AS today_ymd, DATE_FORMAT(NOW(), '%H:%i') AS cur_hhmm`
  );

  const todayYmd = nowOverride
    ? nowOverride.toISOString().slice(0, 10)
    : serverTimeRow?.today_ymd || new Date().toISOString().slice(0, 10);

  let currentMinutes: number;
  if (nowOverride) {
    currentMinutes = nowOverride.getHours() * 60 + nowOverride.getMinutes();
  } else {
    const [curH, curM] = (serverTimeRow?.cur_hhmm || '00:00').split(':');
    currentMinutes = Number(curH) * 60 + Number(curM || 0);
  }

  if (currentMinutes < remMinutes) {
    return false;
  }

  const submittedCount = await queryOne<{ id: number }>(
    `SELECT id FROM daily_counts WHERE count_date = ? AND status = 'SUBMITTED' LIMIT 1`,
    [todayYmd]
  );
  if (submittedCount) {
    return false;
  }

  const existingReminder = await queryOne<{ id: number }>(
    `SELECT id FROM notifications
     WHERE type = 'DAILY_COUNT_REMINDER' AND reminder_date = ?
     LIMIT 1`,
    [todayYmd]
  );
  if (existingReminder) {
    return false;
  }

  await execute(
    `INSERT INTO notifications (
      type, title, message, severity, entity_type, entity_id, target_role, reminder_date
    ) VALUES ('DAILY_COUNT_REMINDER', ?, ?, 'WARNING', 'DAILY_COUNT', ?, 'ALL', ?)`,
    [
      `Daily stock count pending (${todayYmd})`,
      `Today's daily physical stock count has not been submitted yet (reminder time: ${reminderTime}). Please complete the count.`,
      todayYmd,
      todayYmd,
    ]
  );

  return true;
}
