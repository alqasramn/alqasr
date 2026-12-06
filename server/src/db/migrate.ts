import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { execute, pool, query } from './pool.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function splitSqlStatements(sql: string): string[] {
  return sql
    .split(/;\s*(?:\r?\n|$)/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0 && !s.startsWith('--'));
}

export async function runMigrations(): Promise<void> {
  const migrationsDir = path.join(__dirname, 'migrations_tidb');
  const files = fs
    .readdirSync(migrationsDir)
    .filter((f) => f.endsWith('.sql'))
    .sort();

  await execute(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      id INT AUTO_INCREMENT PRIMARY KEY,
      filename VARCHAR(255) NOT NULL UNIQUE,
      applied_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)
    )
  `);

  for (const file of files) {
    const existing = await query<{ filename: string }>(
      'SELECT filename FROM schema_migrations WHERE filename = ?',
      [file]
    );
    if (existing.length > 0) {
      continue;
    }

    const sql = fs.readFileSync(path.join(migrationsDir, file), 'utf-8');
    const statements = splitSqlStatements(sql);
    for (const stmt of statements) {
      await execute(stmt);
    }

    await execute('INSERT INTO schema_migrations (filename) VALUES (?)', [file]);
    console.log(`Applied TiDB migration: ${file}`);
  }
}

if (process.argv[1] && process.argv[1].endsWith('migrate.ts')) {
  runMigrations()
    .then(async () => {
      console.log('TiDB migrations completed successfully');
      await pool.end();
    })
    .catch(async (err) => {
      console.error('Migration failed:', err);
      await pool.end();
      process.exit(1);
    });
}
