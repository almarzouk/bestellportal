import { Queue } from 'bullmq';
import { Redis } from 'ioredis';
import { env } from '../config/env.js';
import { logger } from '../lib/logger.js';

export type JobName = 'email' | 'webhook' | 'import' | 'erp-export' | 'pdf';
export const QUEUE_NAME = 'bestellportal';

let queue: Queue | null = null;
export function redisConnection() {
  return new Redis(env.REDIS_URL, { maxRetriesPerRequest: null });
}
function getQueue() {
  if (!env.REDIS_URL) return null;
  queue ??= new Queue(QUEUE_NAME, { connection: redisConnection() });
  return queue;
}

/**
 * Job einreihen. Mit REDIS_URL über BullMQ (eigener Worker-Prozess, Wiederholung mit
 * exponentiellem Backoff); ohne Redis (lokale Entwicklung) im API-Prozess nach dem Commit.
 * In Tests werden Jobs nicht automatisch ausgeführt.
 */
export async function enqueue(name: JobName, data: Record<string, unknown>) {
  if (env.NODE_ENV === 'test') return;
  const q = getQueue();
  if (q) {
    await q.add(name, data, {
      attempts: 5,
      backoff: { type: 'exponential', delay: 10_000 },
      removeOnComplete: 1000,
    });
    return;
  }
  setTimeout(() => {
    void import('./handlers.js')
      .then((h) => h.runJob(name, data))
      .catch((err) => logger.error({ err, name }, 'Job fehlgeschlagen'));
  }, 750).unref();
}
