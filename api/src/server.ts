import { env } from './config/env.js';
import { createApp } from './app.js';
import { pool } from './db/client.js';
import { runMigrations } from './db/migrate.js';
import { logger } from './lib/logger.js';
import { startScheduler } from './jobs/scheduler.js';

await runMigrations();
const app = createApp();
const server = app.listen(env.PORT, () => logger.info({ port: env.PORT }, 'BestellPortal API gestartet'));
// Ohne Redis laufen periodische Aufgaben im API-Prozess
const stopScheduler = env.REDIS_URL ? () => {} : startScheduler();

const shutdown = (signal: string) => {
  logger.info({ signal }, 'Beende …');
  stopScheduler();
  server.close(() => {
    void pool.end().then(() => process.exit(0));
  });
  setTimeout(() => process.exit(1), 10_000).unref();
};
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
