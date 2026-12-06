import { DbClient, execute } from '../db/pool.js';

export interface ActivityLogInput {
  userId?: number | null;
  username?: string | null;
  userRole?: string | null;
  actionType: string;
  description: string;
  entityType?: string | null;
  entityId?: string | number | null;
  metadata?: Record<string, unknown> | null;
  ipAddress?: string | null;
}

export async function logActivity(
  input: ActivityLogInput,
  db?: DbClient
): Promise<void> {
  const sql = `
    INSERT INTO activity_logs (
      user_id, username, user_role, action_type, description,
      entity_type, entity_id, metadata, ip_address
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `;
  const params = [
    input.userId ?? null,
    input.username ?? null,
    input.userRole ?? null,
    input.actionType,
    input.description,
    input.entityType ?? null,
    input.entityId != null ? String(input.entityId) : null,
    input.metadata ? JSON.stringify(input.metadata) : null,
    input.ipAddress ?? null,
  ];

  if (db) {
    await db.execute(sql, params);
  } else {
    await execute(sql, params);
  }
}
