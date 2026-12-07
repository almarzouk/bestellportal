import type { DbOrTx } from '../db/client.js';
import { notifications } from '../db/schema/index.js';
import { enqueue } from '../jobs/queue.js';

export async function notify(
  tx: DbOrTx,
  userIds: string[],
  n: { type: string; title: string; body: string; link?: string },
) {
  const unique = [...new Set(userIds)].filter(Boolean);
  if (unique.length === 0) return;
  const rows = await tx
    .insert(notifications)
    .values(unique.map((userId) => ({ userId, ...n })))
    .returning({ id: notifications.id });
  for (const r of rows) await enqueue('email', { notificationId: r.id });
}
