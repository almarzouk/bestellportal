/**
 * Testdatenbank vorbereiten.
 *  - In CI wird TEST_DATABASE_URL (PostgreSQL-Service) verwendet.
 *  - Lokal ohne Docker startet ein eingebettetes PostgreSQL auf Port 54311 (temporäres Verzeichnis).
 * Danach: Schema neu anlegen, Migrationen ausführen, kleiner deterministischer Datenbestand.
 */
import { rmSync } from 'node:fs';
import path from 'node:path';
import { TEST_ENV } from './env.js';

let stop: (() => Promise<void>) | undefined;

export async function setup() {
  Object.assign(process.env, TEST_ENV);
  if (process.env.SKIP_DB === '1') return;

  if (!process.env.TEST_DATABASE_URL) {
    const { default: EmbeddedPostgres } = await import('embedded-postgres');
    const dir = path.resolve(import.meta.dirname, '..', '.localdb-test');
    rmSync(dir, { recursive: true, force: true });
    const pg = new EmbeddedPostgres({
      databaseDir: dir,
      user: 'bestellportal',
      password: 'bestellportal-local',
      port: 54311,
      persistent: false,
      initdbFlags: ['--encoding=UTF8', '--locale=C'],
      onLog: () => {},
    });
    await pg.initialise();
    await pg.start();
    await pg.createDatabase('bestellportal_test');
    stop = () => pg.stop();
  }

  const { db, pool } = await import('../src/db/client.js');
  const { sql } = await import('drizzle-orm');
  await db.execute(
    sql.raw(
      'drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public;',
    ),
  );
  const { runMigrations } = await import('../src/db/migrate.js');
  await runMigrations();
  const { seed } = await import('../src/seed/seed.js');
  await seed({ companies: 12, productsPerCategory: 3, ordersPerCompany: [2, 4], quiet: true });
  await pool.end();
}

export async function teardown() {
  await stop?.();
}
