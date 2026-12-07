import { and, eq } from 'drizzle-orm';
import request from 'supertest';
import { createApp } from '../../src/app.js';
import { db } from '../../src/db/client.js';
import { companies, companyUsers, users } from '../../src/db/schema/index.js';
import { DEMO_PASSWORD } from '../../src/seed/demo-accounts.js';

export const app = createApp();
export const STAFF_PASSWORD = process.env.SEED_STAFF_PASSWORD!;

export const ACCOUNTS = {
  buyer: 'einkauf@seeblick-hotel.example',
  approver: 'freigabe@seeblick-hotel.example',
  customerAdmin: 'kundenadmin@seeblick-hotel.example',
  lindeBuyer: 'einkauf@gasthaus-linde.example',
  nordwerkBuyer: 'einkauf@kantine-nordwerk.example',
  admin: 'admin@nordgross.example',
  inside: 'innendienst@nordgross.example',
  field: 'aussendienst@nordgross.example',
  demoBuyer: 'demo.einkauf@seeblick-hotel.example',
  demoAdmin: 'demo.admin@nordgross.example',
} as const;

/** Angemeldeter Client (Cookies bleiben im Agent erhalten) */
export async function login(
  email: string,
  password = email.startsWith('demo.') ? DEMO_PASSWORD : STAFF_PASSWORD,
) {
  const agent = request.agent(app);
  const res = await agent.post('/api/v1/auth/login').send({ email, password });
  if (res.status !== 200)
    throw new Error(`Login ${email} fehlgeschlagen: ${res.status} ${JSON.stringify(res.body)}`);
  return agent;
}

export async function companyByName(name: string) {
  const [c] = await db.select().from(companies).where(eq(companies.name, name));
  if (!c) throw new Error('Firma fehlt: ' + name);
  return c;
}

export async function userByEmail(email: string) {
  const [u] = await db.select().from(users).where(eq(users.email, email));
  if (!u) throw new Error('Benutzer fehlt: ' + email);
  return u;
}

export async function membership(email: string) {
  const u = await userByEmail(email);
  const [m] = await db
    .select()
    .from(companyUsers)
    .where(and(eq(companyUsers.userId, u.id)));
  return { user: u, membership: m! };
}

export const key = () => 'test-' + crypto.randomUUID();
