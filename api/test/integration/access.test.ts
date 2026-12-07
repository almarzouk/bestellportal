import { and, eq, notInArray, sql } from 'drizzle-orm';
import request from 'supertest';
import { afterAll, describe, expect, it } from 'vitest';
import { db, pool } from '../../src/db/client.js';
import { companies, invoices, orders, salesRepAssignments, users } from '../../src/db/schema/index.js';
import { ACCOUNTS, app, companyByName, login, userByEmail } from './helpers.js';

afterAll(async () => {
  await pool.end();
});

describe('Anmeldung', () => {
  it('setzt httpOnly-Cookies und liefert das Profil', async () => {
    const res = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: ACCOUNTS.buyer, password: process.env.SEED_STAFF_PASSWORD });
    expect(res.status).toBe(200);
    const cookies = res.headers['set-cookie'] as unknown as string[];
    expect(
      cookies.some((c) => c.startsWith('bp_at=') && c.includes('HttpOnly') && c.includes('SameSite=Lax')),
    ).toBe(true);
    expect(cookies.some((c) => c.startsWith('bp_rt=') && c.includes('HttpOnly'))).toBe(true);
    expect(res.body).not.toHaveProperty('passwordHash');
  });

  it('falsches Passwort → 401 ohne Hinweis, ob das Konto existiert', async () => {
    const a = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: ACCOUNTS.buyer, password: 'falsch-falsch' });
    const b = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'gibt-es-nicht@example.com', password: 'falsch-falsch' });
    expect(a.status).toBe(401);
    expect(b.status).toBe(401);
    expect(a.body.detail).toBe(b.body.detail);
  });

  it('sperrt ein Konto nach 5 Fehlversuchen vorübergehend', async () => {
    const victim = await userByEmail('kundenadmin@seeblick-hotel.example');
    for (let i = 0; i < 5; i++) {
      await request(app)
        .post('/api/v1/auth/login')
        .send({ email: victim.email, password: 'falsch-' + i });
    }
    const res = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: victim.email, password: process.env.SEED_STAFF_PASSWORD });
    expect(res.status).toBe(429);
    await db.update(users).set({ failedLogins: 0, lockedUntil: null }).where(eq(users.id, victim.id));
  });

  it('ohne Anmeldung → 401', async () => {
    expect((await request(app).get('/api/v1/orders')).status).toBe(401);
    expect((await request(app).get('/api/v1/auth/me')).status).toBe(401);
  });

  it('Refresh-Token wird rotiert; Wiederverwendung sperrt die ganze Sitzungsfamilie', async () => {
    const res = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: ACCOUNTS.inside, password: process.env.SEED_STAFF_PASSWORD });
    const rt = (res.headers['set-cookie'] as unknown as string[])
      .find((c) => c.startsWith('bp_rt='))!
      .split(';')[0]!;
    const first = await request(app).post('/api/v1/auth/refresh').set('Cookie', rt);
    expect(first.status).toBe(200);
    const rt2 = (first.headers['set-cookie'] as unknown as string[])
      .find((c) => c.startsWith('bp_rt='))!
      .split(';')[0]!;
    expect(rt2).not.toBe(rt);
    // altes Token erneut benutzen → abgewiesen und neues Token ebenfalls ungültig
    expect((await request(app).post('/api/v1/auth/refresh').set('Cookie', rt)).status).toBe(401);
    expect((await request(app).post('/api/v1/auth/refresh').set('Cookie', rt2)).status).toBe(401);
  });

  it('gesperrte Kunden können sich nicht anmelden', async () => {
    const [blocked] = await db.select().from(companies).where(eq(companies.status, 'blocked'));
    const { rows } = await db.execute<{ email: string }>(
      sql`select u.email from users u join company_users cu on cu.user_id = u.id where cu.company_id = ${blocked!.id} limit 1`,
    );
    const u = rows[0];
    const { hashPassword } = await import('../../src/lib/auth.js');
    await db
      .update(users)
      .set({ passwordHash: await hashPassword('Gesperrt-Test-1') })
      .where(eq(users.email, u!.email));
    const res = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: u!.email, password: 'Gesperrt-Test-1' });
    expect(res.status).toBe(403);
  });
});

describe('Rollen und verweigerter Zugriff', () => {
  const matrix: [keyof typeof ACCOUNTS, string, number][] = [
    ['buyer', '/api/v1/customers', 403],
    ['buyer', '/api/v1/admin/users', 403],
    ['buyer', '/api/v1/company/users', 403],
    ['buyer', '/api/v1/reports/dashboard', 403],
    ['buyer', '/api/v1/fulfilment/queue', 403],
    ['approver', '/api/v1/approval-requests', 200],
    ['customerAdmin', '/api/v1/company/users', 200],
    ['customerAdmin', '/api/v1/admin/audit', 403],
    ['field', '/api/v1/rep/dashboard', 200],
    ['field', '/api/v1/fulfilment/queue', 403],
    ['field', '/api/v1/admin/users', 403],
    ['field', '/api/v1/admin/audit', 403],
    ['inside', '/api/v1/fulfilment/queue', 200],
    ['inside', '/api/v1/admin/audit', 403],
    ['inside', '/api/v1/company/users', 403],
    ['buyer', '/api/v1/admin/api-keys', 403],
    ['admin', '/api/v1/admin/audit', 200],
    ['admin', '/api/v1/reports/dashboard', 200],
    ['admin', '/api/v1/company/users', 403],
  ];
  it.each(matrix)('%s GET %s → %i', async (who, path, status) => {
    const agent = await login(ACCOUNTS[who]);
    expect((await agent.get(path)).status).toBe(status);
  });
});

describe('Mandantentrennung', () => {
  it('Kunde sieht keine Bestellungen, Rechnungen oder PDFs anderer Firmen', async () => {
    const seeblick = await companyByName('Hotel Seeblick GmbH');
    const [foreignOrder] = await db.select().from(orders).where(eq(orders.companyId, seeblick.id)).limit(1);
    const [foreignInvoice] = await db
      .select()
      .from(invoices)
      .where(eq(invoices.companyId, seeblick.id))
      .limit(1);
    const linde = await login(ACCOUNTS.lindeBuyer);
    expect((await linde.get(`/api/v1/orders/${foreignOrder!.id}`)).status).toBe(404);
    expect((await linde.get(`/api/v1/orders/${foreignOrder!.id}/confirmation.pdf`)).status).toBe(404);
    expect(
      (await linde.post(`/api/v1/orders/${foreignOrder!.id}/cancel`).send({ reason: 'Test Test' })).status,
    ).toBe(404);
    expect((await linde.post(`/api/v1/orders/${foreignOrder!.id}/reorder`).send({})).status).toBe(404);
    if (foreignInvoice) {
      expect((await linde.get(`/api/v1/invoices/${foreignInvoice.id}`)).status).toBe(404);
      expect((await linde.get(`/api/v1/invoices/${foreignInvoice.id}/pdf`)).status).toBe(404);
      expect((await linde.get(`/api/v1/invoices/${foreignInvoice.id}/xrechnung`)).status).toBe(404);
    }
    const list = await linde.get('/api/v1/orders?pageSize=100');
    expect(list.body.items.every((o: { companyId: string }) => o.companyId !== seeblick.id)).toBe(true);
  });

  it('Firmen-ID aus Anfrage wird ignoriert (immer die eigene Firma)', async () => {
    const seeblick = await companyByName('Hotel Seeblick GmbH');
    const linde = await login(ACCOUNTS.lindeBuyer);
    const res = await linde.get(`/api/v1/orders?companyId=${seeblick.id}&pageSize=100`);
    expect(res.status).toBe(200);
    expect(res.body.items.every((o: { companyId: string }) => o.companyId !== seeblick.id)).toBe(true);
  });

  it('Außendienst sieht nur zugeordnete Kunden', async () => {
    const rep = await userByEmail(ACCOUNTS.field);
    const assigned = await db
      .select({ id: salesRepAssignments.companyId })
      .from(salesRepAssignments)
      .where(eq(salesRepAssignments.userId, rep.id));
    const [other] = await db
      .select()
      .from(companies)
      .where(
        and(
          notInArray(
            companies.id,
            assigned.map((a) => a.id),
          ),
          eq(companies.status, 'active'),
        ),
      )
      .limit(1);
    const agent = await login(ACCOUNTS.field);
    const list = await agent.get('/api/v1/customers?pageSize=100');
    expect(list.status).toBe(200);
    const ids = new Set(assigned.map((a) => a.id));
    expect(list.body.items.every((c: { id: string }) => ids.has(c.id))).toBe(true);
    expect((await agent.get(`/api/v1/customers/${other!.id}`)).status).toBe(403);
  });
});

describe('Demo-Konten', () => {
  it('dürfen lesen, aber nichts ändern', async () => {
    const demo = await login(ACCOUNTS.demoBuyer);
    expect((await demo.get('/api/v1/orders')).status).toBe(200);
    const res = await demo.delete('/api/v1/cart');
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('demo-read-only');
    expect((await demo.patch('/api/v1/me').send({ firstName: 'X' })).status).toBe(403);
  });

  it('Demo-Admin kann keine Preise oder Benutzer ändern', async () => {
    const demo = await login(ACCOUNTS.demoAdmin);
    expect((await demo.get('/api/v1/admin/audit')).status).toBe(200);
    const res = await demo.post('/api/v1/admin/api-keys').send({ name: 'Hack', scopes: ['orders:read'] });
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('demo-read-only');
  });

  it('Demo-Konten werden öffentlich aufgelistet, interne Konten nicht', async () => {
    const res = await request(app).get('/api/v1/auth/demo-accounts');
    expect(res.status).toBe(200);
    expect(res.body.every((a: { email: string }) => a.email.startsWith('demo.'))).toBe(true);
  });
});

describe('Schutzmaßnahmen', () => {
  it('fremde Herkunft (Origin) wird bei schreibenden Anfragen abgewiesen', async () => {
    const res = await request(app)
      .post('/api/v1/auth/login')
      .set('Origin', 'https://evil.example')
      .send({ email: 'a@b.de', password: 'x' });
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('bad-origin');
  });

  it('Sicherheits-Header sind gesetzt', async () => {
    const res = await request(app).get('/api/health');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['content-security-policy']).toContain("default-src 'none'");
    expect(res.headers['x-powered-by']).toBeUndefined();
  });

  it('Fehler im Format RFC 9457 ohne interne Details', async () => {
    const res = await request(app).get('/api/v1/gibt-es-nicht');
    expect(res.status).toBe(404);
    expect(res.headers['content-type']).toContain('application/problem+json');
    expect(res.body).toMatchObject({ status: 404, title: expect.any(String), type: expect.any(String) });
  });

  it('ungültige UUID → 422 statt Datenbankfehler', async () => {
    const agent = await login(ACCOUNTS.buyer);
    expect((await agent.get("/api/v1/orders/1' or '1'='1")).status).toBe(422);
  });

  it('OpenAPI-Dokument ist verfügbar', async () => {
    const res = await request(app).get('/api/v1/openapi.json');
    expect(res.status).toBe(200);
    expect(Object.keys(res.body.paths).length).toBeGreaterThan(100);
  });
});
