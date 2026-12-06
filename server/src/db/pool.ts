import fs from 'fs';
import mysql, { Pool, PoolConnection, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { env } from '../config/env.js';

const sslConfig: mysql.SslOptions = {
  minVersion: 'TLSv1.2',
  rejectUnauthorized: env.tidb.sslRejectUnauthorized,
};

if (env.tidb.sslCaPath && fs.existsSync(env.tidb.sslCaPath)) {
  sslConfig.ca = fs.readFileSync(env.tidb.sslCaPath, 'utf-8');
}

export const pool: Pool = mysql.createPool({
  host: env.tidb.host,
  port: env.tidb.port,
  user: env.tidb.user,
  password: env.tidb.password,
  database: env.tidb.database,
  ssl: sslConfig,
  waitForConnections: true,
  connectionLimit: 15,
  queueLimit: 0,
  decimalNumbers: true,
  enableKeepAlive: true,
  keepAliveInitialDelay: 10000,
});

export interface DbClient {
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T[]>;
  queryOne<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T | null>;
  execute(sql: string, params?: unknown[]): Promise<ResultSetHeader>;
}

function wrapConnection(conn: PoolConnection): DbClient {
  return {
    async query<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T[]> {
      const [rows] = await conn.query<RowDataPacket[]>(sql, params);
      return rows as unknown as T[];
    },
    async queryOne<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T | null> {
      const [rows] = await conn.query<RowDataPacket[]>(sql, params);
      return (rows[0] as unknown as T) ?? null;
    },
    async execute(sql: string, params: unknown[] = []): Promise<ResultSetHeader> {
      const [result] = await conn.query<ResultSetHeader>(sql, params);
      return result;
    },
  };
}

export async function query<T = Record<string, unknown>>(
  sql: string,
  params: unknown[] = []
): Promise<T[]> {
  const [rows] = await pool.query<RowDataPacket[]>(sql, params);
  return rows as unknown as T[];
}

export async function queryOne<T = Record<string, unknown>>(
  sql: string,
  params: unknown[] = []
): Promise<T | null> {
  const [rows] = await pool.query<RowDataPacket[]>(sql, params);
  return (rows[0] as unknown as T) ?? null;
}

export async function execute(sql: string, params: unknown[] = []): Promise<ResultSetHeader> {
  const [result] = await pool.query<ResultSetHeader>(sql, params);
  return result;
}

export async function withTransaction<T>(fn: (db: DbClient) => Promise<T>): Promise<T> {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const result = await fn(wrapConnection(conn));
    await conn.commit();
    return result;
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}
