/**
 * Startet eine lokale PostgreSQL-Instanz ohne Docker (Binärdateien aus dem
 * npm-Paket "embedded-postgres", Daten in api/.localdb). Nur für Entwicklung
 * und Tests auf Rechnern ohne Docker; Produktion nutzt docker compose.
 *
 *   npm run db:local            -> Port 54310, Datenbank "bestellportal"
 *   npm run db:local -- --test  -> Port 54311, Datenbank "bestellportal_test"
 */
import EmbeddedPostgres from 'embedded-postgres';
import { existsSync } from 'node:fs';
import path from 'node:path';

const test = process.argv.includes('--test');
const port = test ? 54311 : 54310;
const database = test ? 'bestellportal_test' : 'bestellportal';
const dir = path.resolve(import.meta.dirname, '..', test ? '.localdb-test' : '.localdb');

const pg = new EmbeddedPostgres({
  databaseDir: dir,
  user: 'bestellportal',
  password: 'bestellportal-local',
  port,
  persistent: !test,
  initdbFlags: ['--encoding=UTF8', '--locale=C'],
  onLog: () => {},
});

const fresh = !existsSync(path.join(dir, 'PG_VERSION'));
if (fresh) await pg.initialise();
await pg.start();
try {
  await pg.createDatabase(database);
} catch {
  /* existiert bereits */
}
console.log(`PostgreSQL läuft: postgres://bestellportal:bestellportal-local@127.0.0.1:${port}/${database}`);

const stop = async () => {
  await pg.stop();
  process.exit(0);
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
