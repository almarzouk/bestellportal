import { Worker } from 'bullmq';
import { env } from './config/env.js';
import { pool } from './db/client.js';
import { runJob } from './jobs/handlers.js';
import { QUEUE_NAME, redisConnection, type JobName } from './jobs/queue.js';
import { startScheduler } from './jobs/scheduler.js';
import { logger } from './lib/logger.js';

if (!env.REDIS_URL) {
  logger.error('REDIS_URL fehlt – der Worker wird nur mit Redis benötigt.');
  process.exit(1);
}

const worker = new Worker(
  QUEUE_NAME,
  async (job) => runJob(job.name as JobName, job.data as Record<string, unknown>),
  {
    connection: redisConnection(),
    concurrency: 4,
  },
);
worker.on('failed', (job, err) =>
  logger.warn({ job: job?.name, id: job?.id, err: err.message }, 'Job fehlgeschlagen'),
);
const stopScheduler = startScheduler();
logger.info('Worker gestartet');

const shutdown = async () => {
  stopScheduler();
  await worker.close();
  await pool.end();
  process.exit(0);
};
process.on('SIGTERM', () => void shutdown());
process.on('SIGINT', () => void shutdown());
