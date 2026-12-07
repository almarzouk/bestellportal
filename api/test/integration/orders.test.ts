import { and, eq, gt, inArray, sql } from 'drizzle-orm';
import type { Agent } from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { db, pool } from '../../src/db/client.js';
import {
  approvalRequests,
  carts,
  companyUsers,
  creditAccounts,
  orders,
  packagingUnits,
  productVariants,
  products,
  stockLevels,
} from '../../src/db/schema/index.js';
import { ACCOUNTS, companyByName, key, login, membership } from './helpers.js';

/** Ein aktiver, lagernder Artikel mit kleiner Mindestmenge */
async function orderableVariant(offset = 0) {
  const rows = await db
    .select({ id: productVariants.id, min: packagingUnits.minOrderQuantity })
    .from(productVariants)
    .innerJoin(products, eq(products.id, productVariants.productId))
    .innerJoin(packagingUnits, eq(packagingUnits.variantId, productVariants.id))
    .innerJoin(stockLevels, eq(stockLevels.variantId, productVariants.id))
    .where(and(eq(products.isActive, true), gt(stockLevels.onHand, 500)))
    .orderBy(productVariants.sku)
    .limit(1)
    .offset(offset);
  return rows[0]!;
}

async function fillCart(agent: Agent, quantityFactor = 1, offset = 0) {
  await agent.delete('/api/v1/cart').expect(200);
  const v = await orderableVariant(offset);
  const res = await agent
    .post('/api/v1/cart/items')
    .send({ variantId: v.id, quantity: v.min * quantityFactor });
  expect(res.status).toBe(200);
  return res.body.cart as { grossCents: number; netCents: number };
}

async function checkoutBody(agent: Agent) {
  const addresses = (await agent.get('/api/v1/company/addresses').expect(200)).body as {
    id: string;
    type: string;
  }[];
  return {
    shippingAddressId: addresses.find((a) => a.type === 'shipping')!.id,
    billingAddressId: addresses.find((a) => a.type === 'billing')!.id,
    acceptAgb: true,
  };
}

afterAll(async () => {
  await pool.end();
});

describe('Bestellung absenden', () => {
  let buyer: Agent;
  beforeAll(async () => {
    buyer = await login(ACCOUNTS.buyer);
  });

  it('verlangt die Annahme der AGB', async () => {
    await fillCart(buyer);
    const body = { ...(await checkoutBody(buyer)), acceptAgb: false };
    const res = await buyer.post('/api/v1/orders').set('Idempotency-Key', key()).send(body);
    expect(res.status).toBe(422);
  });

  it('verlangt einen Idempotency-Key', async () => {
    const res = await buyer.post('/api/v1/orders').send(await checkoutBody(buyer));
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('idempotency-key-missing');
    expect(res.headers['content-type']).toContain('application/problem+json');
  });

  it('legt bei Wiederholung mit gleichem Schlüssel keine zweite Bestellung an', async () => {
    const body = { ...(await checkoutBody(buyer)), customerReference: 'IDEM-TEST' };
    const k = key();
    const [a, b] = await Promise.all([
      buyer.post('/api/v1/orders').set('Idempotency-Key', k).send(body),
      buyer.post('/api/v1/orders').set('Idempotency-Key', k).send(body),
    ]);
    const statuses = [a.status, b.status].sort();
    // entweder beide 201 (gespeicherte Antwort) oder eine noch in Bearbeitung (409)
    expect(statuses[0]).toBe(201);
    expect([201, 409]).toContain(statuses[1]);
    const replay = await buyer.post('/api/v1/orders').set('Idempotency-Key', k).send(body);
    expect(replay.status).toBe(201);
    expect(replay.body.id).toBe(a.status === 201 ? a.body.id : b.body.id);
    const count = await db
      .select({ n: sql<number>`count(*)` })
      .from(orders)
      .where(eq(orders.customerReference, 'IDEM-TEST'));
    expect(Number(count[0]!.n)).toBe(1);
  });

  it('lehnt einen wiederverwendeten Schlüssel mit anderen Daten ab', async () => {
    await fillCart(buyer);
    const body = await checkoutBody(buyer);
    const k = key();
    await buyer
      .post('/api/v1/orders')
      .set('Idempotency-Key', k)
      .send({ ...body, customerReference: 'A' })
      .expect(201);
    await fillCart(buyer);
    const res = await buyer
      .post('/api/v1/orders')
      .set('Idempotency-Key', k)
      .send({ ...body, customerReference: 'B' });
    expect(res.status).toBe(422);
    expect(res.body.code).toBe('idempotency-mismatch');
  });

  it('leerer Warenkorb kann nicht bestellt werden', async () => {
    await buyer.delete('/api/v1/cart').expect(200);
    const res = await buyer
      .post('/api/v1/orders')
      .set('Idempotency-Key', key())
      .send(await checkoutBody(buyer));
    expect(res.status).toBeGreaterThanOrEqual(400);
    expect(res.status).toBeLessThan(500);
  });
});

describe('Freigabe-Workflow', () => {
  it('Bestellung über dem persönlichen Limit wartet auf Freigabe; Freigeber gibt frei', async () => {
    const buyer = await login(ACCOUNTS.buyer);
    const { membership: m } = await membership(ACCOUNTS.buyer);
    await db
      .update(companyUsers)
      .set({ orderLimitCents: 100 })
      .where(and(eq(companyUsers.userId, m.userId), eq(companyUsers.companyId, m.companyId)));
    await fillCart(buyer);
    const res = await buyer
      .post('/api/v1/orders')
      .set('Idempotency-Key', key())
      .send(await checkoutBody(buyer));
    expect(res.status).toBe(201);
    expect(res.body.status).toBe('pending_approval');
    expect(res.body.approvalReasons.join(' ')).toContain('Bestelllimit');

    const [ar] = await db.select().from(approvalRequests).where(eq(approvalRequests.orderId, res.body.id));
    // Einkäufer hat keine Freigaberechte
    expect((await buyer.post(`/api/v1/approval-requests/${ar!.id}/approve`).send({})).status).toBe(403);

    const approver = await login(ACCOUNTS.approver);
    const ok = await approver.post(`/api/v1/approval-requests/${ar!.id}/approve`).send({ comment: 'passt' });
    expect(ok.status).toBe(200);
    expect(['submitted', 'credit_hold']).toContain(ok.body.status);
    // zweite Entscheidung wird abgewiesen
    expect(
      (await approver.post(`/api/v1/approval-requests/${ar!.id}/reject`).send({ comment: 'doch nicht' }))
        .status,
    ).toBe(409);
    await db
      .update(companyUsers)
      .set({ orderLimitCents: m.orderLimitCents })
      .where(and(eq(companyUsers.userId, m.userId), eq(companyUsers.companyId, m.companyId)));
  });

  it('niemand kann die eigene Bestellung freigeben (auch nach Rollenwechsel)', async () => {
    const buyer = await login(ACCOUNTS.buyer);
    const { membership: m } = await membership(ACCOUNTS.buyer);
    await db
      .update(companyUsers)
      .set({ orderLimitCents: 100 })
      .where(and(eq(companyUsers.userId, m.userId), eq(companyUsers.companyId, m.companyId)));
    await fillCart(buyer);
    const res = await buyer
      .post('/api/v1/orders')
      .set('Idempotency-Key', key())
      .send(await checkoutBody(buyer));
    expect(res.body.status).toBe('pending_approval');
    const [ar] = await db.select().from(approvalRequests).where(eq(approvalRequests.orderId, res.body.id));

    // Einkäufer wird zum Freigeber befördert und versucht, die eigene Bestellung freizugeben
    await db
      .update(companyUsers)
      .set({ role: 'approver', orderLimitCents: m.orderLimitCents })
      .where(and(eq(companyUsers.userId, m.userId), eq(companyUsers.companyId, m.companyId)));
    const promoted = await login(ACCOUNTS.buyer);
    const self = await promoted.post(`/api/v1/approval-requests/${ar!.id}/approve`).send({});
    expect(self.status).toBe(403);
    expect(self.body.code).toBe('self-approval');
    await db
      .update(companyUsers)
      .set({ role: 'buyer' })
      .where(and(eq(companyUsers.userId, m.userId), eq(companyUsers.companyId, m.companyId)));
  });

  it('Freigeber eines anderen Unternehmens sieht die Anfrage nicht', async () => {
    const seeblick = await companyByName('Hotel Seeblick GmbH');
    const [ar] = await db
      .select()
      .from(approvalRequests)
      .where(and(eq(approvalRequests.companyId, seeblick.id), eq(approvalRequests.status, 'pending')));
    const { membership: m } = await membership(ACCOUNTS.lindeBuyer);
    await db
      .update(companyUsers)
      .set({ role: 'approver' })
      .where(and(eq(companyUsers.userId, m.userId), eq(companyUsers.companyId, m.companyId)));
    const other = await login(ACCOUNTS.lindeBuyer);
    const res = await other.post(`/api/v1/approval-requests/${ar!.id}/approve`).send({});
    expect(res.status).toBe(404);
    await db
      .update(companyUsers)
      .set({ role: 'buyer' })
      .where(and(eq(companyUsers.userId, m.userId), eq(companyUsers.companyId, m.companyId)));
  });
});

describe('Kreditrahmen unter Last', () => {
  it('gleichzeitige Bestellungen überschreiten den Kreditrahmen nicht', async () => {
    const nordwerk = await companyByName('Kantine Nordwerk AG');
    // alle Nicht-Demo-Benutzer der Kantine ohne Limit, jeweils ein Warenkorb mit gleichem Inhalt
    const members = await db
      .select({ userId: companyUsers.userId })
      .from(companyUsers)
      .where(eq(companyUsers.companyId, nordwerk.id));
    await db
      .update(companyUsers)
      .set({ orderLimitCents: null })
      .where(eq(companyUsers.companyId, nordwerk.id));
    await db.delete(carts).where(
      inArray(
        carts.userId,
        members.map((m) => m.userId),
      ),
    );

    const { STAFF_PASSWORD } = await import('./helpers.js');
    const agents: Agent[] = [];
    const emails = await db.execute<{ email: string }>(
      sql`select u.email from users u join company_users cu on cu.user_id = u.id where cu.company_id = ${nordwerk.id} and not u.is_demo`,
    );
    // Passwort für alle Kantinen-Benutzer auf das Testpasswort setzen
    const { hashPassword } = await import('../../src/lib/auth.js');
    const hash = await hashPassword(STAFF_PASSWORD);
    await db.execute(
      sql`update users set password_hash = ${hash} where id in (select user_id from company_users where company_id = ${nordwerk.id}) and not is_demo`,
    );
    let gross = 0;
    for (const row of emails.rows) {
      const a = await login(row.email, STAFF_PASSWORD);
      const cart = await fillCart(a, 3);
      gross = cart.grossCents;
      agents.push(a);
    }
    expect(agents.length).toBeGreaterThanOrEqual(3);

    // Kreditrahmen: genau eine Bestellung passt noch hinein
    const [acc] = await db.select().from(creditAccounts).where(eq(creditAccounts.companyId, nordwerk.id));
    await db
      .update(creditAccounts)
      .set({ limitCents: acc!.usedCents + Math.round(gross * 1.5) })
      .where(eq(creditAccounts.companyId, nordwerk.id));

    const results = await Promise.all(
      agents.map(async (a) =>
        a
          .post('/api/v1/orders')
          .set('Idempotency-Key', key())
          .send(await checkoutBody(a)),
      ),
    );
    for (const r of results) expect(r.status).toBe(201);
    const statuses = results.map((r) => r.body.status as string);
    expect(statuses.filter((s) => s === 'submitted')).toHaveLength(1);
    expect(statuses.filter((s) => s === 'credit_hold')).toHaveLength(agents.length - 1);

    const [after] = await db.select().from(creditAccounts).where(eq(creditAccounts.companyId, nordwerk.id));
    expect(after!.usedCents).toBeLessThanOrEqual(after!.limitCents);
    expect(after!.usedCents).toBe(acc!.usedCents + gross);
  });
});
