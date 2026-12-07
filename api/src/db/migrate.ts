import { migrate } from 'drizzle-orm/node-postgres/migrator';
import path from 'node:path';
import { db, pool } from './client.js';

export async function runMigrations() {
  await migrate(db, { migrationsFolder: path.resolve(import.meta.dirname, '../../drizzle') });
}

if (process.argv[1] && import.meta.filename === path.resolve(process.argv[1])) {
  await runMigrations();
  console.warn('Migrationen ausgeführt.');
  await pool.end();
}
