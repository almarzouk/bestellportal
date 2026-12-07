/**
 * Realistische, synthetische Demo-Daten (fester Zufalls-Seed, deutsche Namen und Adressen).
 * Alle Personen, Firmen, Adressen und USt-IdNr. sind erfunden; E-Mail-Adressen nutzen die
 * reservierte Top-Level-Domain .example.
 */
import { fakerDE as faker } from '@faker-js/faker';
import { sql } from 'drizzle-orm';
import type { PgTable } from 'drizzle-orm/pg-core';
import { env } from '../config/env.js';
import { db, type Db } from '../db/client.js';
import * as s from '../db/schema/index.js';
import { resolvePrice, type PriceCandidates } from '../domain/pricing.js';
import { hashPassword, randomToken, sha256 } from '../lib/auth.js';
import { totals } from '../lib/money.js';
import { BRANDS, CUSTOMER_TYPES, GROUPS, NAME_SUFFIX, QUALIFIERS } from './catalog-data.js';
import { DEMO_PASSWORD } from './demo-accounts.js';

const DAY = 86400_000;
const uuid = () => faker.string.uuid();
const pick = <T>(a: readonly T[]): T => a[faker.number.int({ min: 0, max: a.length - 1 })]!;

/** Echte Orte mit passender PLZ, damit Adressen glaubwürdig aussehen. */
const CITIES: readonly (readonly [string, string])[] = [
  ['Hamburg', '20095'],
  ['Bremen', '28195'],
  ['Hannover', '30159'],
  ['Lüneburg', '21335'],
  ['Kiel', '24103'],
  ['Lübeck', '23552'],
  ['Rostock', '18055'],
  ['Schwerin', '19053'],
  ['Oldenburg', '26122'],
  ['Osnabrück', '49074'],
  ['Münster', '48143'],
  ['Bielefeld', '33602'],
  ['Braunschweig', '38100'],
  ['Göttingen', '37073'],
  ['Celle', '29221'],
  ['Cuxhaven', '27472'],
  ['Wilhelmshaven', '26382'],
  ['Emden', '26721'],
  ['Flensburg', '24937'],
  ['Husum', '25813'],
  ['Stade', '21682'],
  ['Wolfsburg', '38440'],
  ['Hildesheim', '31134'],
  ['Magdeburg', '39104'],
  ['Berlin', '10117'],
  ['Potsdam', '14467'],
  ['Leipzig', '04109'],
  ['Dresden', '01067'],
  ['Erfurt', '99084'],
  ['Kassel', '34117'],
  ['Dortmund', '44135'],
  ['Essen', '45127'],
  ['Düsseldorf', '40213'],
  ['Köln', '50667'],
  ['Bonn', '53111'],
  ['Frankfurt am Main', '60311'],
  ['Wiesbaden', '65183'],
  ['Mainz', '55116'],
  ['Heidelberg', '69117'],
  ['Stuttgart', '70173'],
  ['Freiburg im Breisgau', '79098'],
  ['Nürnberg', '90402'],
  ['München', '80331'],
  ['Augsburg', '86150'],
  ['Regensburg', '93047'],
  ['Würzburg', '97070'],
  ['Timmendorfer Strand', '23669'],
  ['Westerland', '25980'],
  ['Norderney', '26548'],
  ['Warnemünde', '18119'],
  ['Binz', '18609'],
  ['Bad Zwischenahn', '26160'],
];
const pickCity = () => pick(CITIES);
const chance = (p: number) => faker.number.float({ min: 0, max: 1 }) < p;
const isoDate = (d: Date) => d.toISOString().slice(0, 10);
const slugify = (v: string) =>
  v
    .toLowerCase()
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .replace(/ß/g, 'ss')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

async function insertChunked<T extends PgTable>(tx: Db, table: T, rows: T['$inferInsert'][], size = 400) {
  for (let i = 0; i < rows.length; i += size) {
    await tx.insert(table).values(rows.slice(i, i + size) as never);
  }
}

/** Gültige, aber erfundene USt-IdNr. im Format DE + 9 Ziffern */
const vatId = () => 'DE' + faker.string.numeric({ length: 9, allowLeadingZeros: false });

export interface SeedOptions {
  companies?: number;
  productsPerCategory?: number;
  ordersPerCompany?: [number, number];
  quiet?: boolean;
}

export async function seed(opts: SeedOptions = {}) {
  const t0 = Date.now();
  const log = (m: string) =>
    !opts.quiet && console.log('·', m, '(' + ((Date.now() - t0) / 1000).toFixed(1) + ' s)');
  faker.seed(20261207);
  const now = Date.now();
  const COMPANIES = opts.companies ?? 120;
  const PER_CAT = opts.productsPerCategory ?? 30;
  const [ORD_MIN, ORD_MAX] = opts.ordersPerCompany ?? [8, 32];

  const internalPassword = env.SEED_STAFF_PASSWORD ?? randomToken(18);
  const [demoHash, internalHash, syntheticHash] = await Promise.all([
    hashPassword(DEMO_PASSWORD),
    hashPassword(internalPassword),
    hashPassword(randomToken(18)),
  ]);

  // ------------------------------------------------------------ Stammdaten
  const terms = [
    { id: uuid(), code: 'NETTO14', label: '14 Tage netto', netDays: 14, discountPercent: 0, discountDays: 0 },
    { id: uuid(), code: 'NETTO30', label: '30 Tage netto', netDays: 30, discountPercent: 0, discountDays: 0 },
    {
      id: uuid(),
      code: 'SKONTO2',
      label: '10 Tage 2 % Skonto, 30 Tage netto',
      netDays: 30,
      discountPercent: 2,
      discountDays: 10,
    },
    { id: uuid(), code: 'NETTO45', label: '45 Tage netto', netDays: 45, discountPercent: 0, discountDays: 0 },
    { id: uuid(), code: 'VORKASSE', label: 'Vorkasse', netDays: 0, discountPercent: 0, discountDays: 0 },
  ];
  await db.insert(s.paymentTerms).values(terms);
  const lists = {
    STANDARD: { id: uuid(), code: 'STANDARD', name: 'Standardpreisliste', isDefault: true, factor: 1 },
    GASTRO: { id: uuid(), code: 'GASTRO-PLUS', name: 'Gastro Plus (−6 %)', isDefault: false, factor: 0.94 },
    HOTEL: { id: uuid(), code: 'HOTEL-KETTE', name: 'Hotelketten (−12 %)', isDefault: false, factor: 0.88 },
  };
  await db.insert(s.priceLists).values(Object.values(lists).map(({ factor: _f, ...l }) => l));

  // ------------------------------------------------------------ Katalog
  const attrCodes = new Map<string, string>();
  const attrRows: (typeof s.attributes.$inferInsert)[] = [];
  const ensureAttr = (code: string, name: string, unit?: string) => {
    if (!attrCodes.has(code)) {
      const id = uuid();
      attrCodes.set(code, id);
      attrRows.push({ id, code, name, unit: unit ?? null, isFilterable: true });
    }
    return attrCodes.get(code)!;
  };
  ensureAttr('material', 'Material');
  ensureAttr('spuelmaschinenfest', 'Spülmaschinenfest');

  const categoryRows: (typeof s.categories.$inferInsert)[] = [];
  const productRows: (typeof s.products.$inferInsert)[] = [];
  const variantRows: (typeof s.productVariants.$inferInsert)[] = [];
  const packRows: (typeof s.packagingUnits.$inferInsert)[] = [];
  const stockRows: (typeof s.stockLevels.$inferInsert)[] = [];
  const priceRows: (typeof s.priceListItems.$inferInsert)[] = [];
  const tierRows: (typeof s.tierPrices.$inferInsert)[] = [];
  const attrValueRows: (typeof s.attributeValues.$inferInsert)[] = [];
  const mediaRows: (typeof s.productMedia.$inferInsert)[] = [];
  const relationRows: (typeof s.productRelations.$inferInsert)[] = [];

  interface V {
    id: string;
    sku: string;
    name: string;
    productId: string;
    categoryId: string;
    vatRate: number;
    per: number;
    min: number;
    list: number;
  }
  const variants: V[] = [];
  const skuSeen = new Set<string>();
  let groupIdx = 0;
  for (const g of GROUPS) {
    groupIdx++;
    const gid = uuid();
    categoryRows.push({
      id: gid,
      slug: slugify(g.name),
      name: g.name,
      sortOrder: groupIdx,
      description: 'Sortiment ' + g.name,
    });
    let catIdx = 0;
    for (const c of g.categories) {
      catIdx++;
      const cid = uuid();
      categoryRows.push({ id: cid, parentId: gid, slug: slugify(c.name), name: c.name, sortOrder: catIdx });
      const attrId = c.variants.attr ? ensureAttr(c.variants.attr, c.variants.label, c.variants.unit) : null;
      const usedNames = new Set<string>();
      const catProducts: string[] = [];
      for (let p = 0; p < PER_CAT; p++) {
        let name = '';
        let brand = '';
        for (let tries = 0; tries < 20; tries++) {
          brand = pick(BRANDS);
          name = pick(c.bases) + ' ' + pick(QUALIFIERS) + (c.materials ? ', ' + pick(c.materials) : '');
          if (!usedNames.has(name + brand)) break;
        }
        if (usedNames.has(name + brand)) name += ' ' + (p + 1);
        usedNames.add(name + brand);
        const pid = uuid();
        catProducts.push(pid);
        const material = c.materials ? (name.split(', ')[1] ?? null) : null;
        productRows.push({
          id: pid,
          categoryId: cid,
          slug: slugify(brand + ' ' + name) + '-' + faker.string.alphanumeric({ length: 4, casing: 'lower' }),
          name,
          brand,
          vatRate: c.vat ?? 19,
          description:
            name +
            ' von ' +
            brand +
            '. ' +
            pick([
              'Robust und für den täglichen Einsatz in der Profiküche ausgelegt.',
              'Bewährt in Hotellerie und Gemeinschaftsverpflegung.',
              'Langlebig, leicht zu reinigen und HACCP-gerecht.',
              'Gute Qualität zum fairen Preis – ideal für den Großverbrauch.',
              'Formschön und stapelbar, spart Platz im Lager.',
            ]) +
            (material ? ' Material: ' + material + '.' : ''),
          isActive: chance(0.97),
          createdAt: new Date(now - faker.number.int({ min: 30, max: 900 }) * DAY),
        });
        mediaRows.push({
          productId: pid,
          kind: 'image',
          url: '/produktbilder/' + g.icon + '.svg',
          alt: name,
          sortOrder: 0,
        });
        if (chance(0.25)) {
          mediaRows.push({
            productId: pid,
            kind: 'datasheet',
            url: '/datenblatt-muster.pdf',
            alt: 'Datenblatt ' + name,
            sortOrder: 1,
          });
        }
        const count = faker.number.int({ min: 1, max: Math.min(4, c.variants.values.length) });
        const start = faker.number.int({ min: 0, max: c.variants.values.length - count });
        const basePrice = faker.number.float({ min: c.priceRange[0], max: c.priceRange[1] });
        const [per, min] = pick(c.pack);
        for (let vi = 0; vi < count; vi++) {
          const value = c.variants.values[start + vi]!;
          let sku: string;
          do {
            sku = 'NG-' + String(groupIdx) + String(catIdx).padStart(2, '0') + '-' + faker.string.numeric(5);
          } while (skuSeen.has(sku));
          skuSeen.add(sku);
          const vid = uuid();
          const listCents = Math.max(1, Math.round(basePrice * (1 + vi * 0.18) * 100));
          variantRows.push({
            id: vid,
            productId: pid,
            sku,
            name: c.variants.label + ' ' + value,
            ean: '40' + faker.string.numeric(11),
            baseUnit: c.baseUnit,
            weightGrams: faker.number.int({ min: 20, max: 8000 }),
            isActive: true,
          });
          packRows.push({
            variantId: vid,
            unitName: per > 1 ? pick(['Karton', 'Packung', 'Tray']) : 'Stück',
            quantityPerUnit: per,
            minOrderQuantity: min,
          });
          const restock = chance(0.08);
          stockRows.push({
            variantId: vid,
            onHand: restock ? 0 : faker.number.int({ min: per * 3, max: per * 400 }),
            reserved: 0,
            restockDate: restock
              ? isoDate(new Date(now + faker.number.int({ min: 3, max: 21 }) * DAY))
              : null,
          });
          for (const l of Object.values(lists)) {
            priceRows.push({
              priceListId: l.id,
              variantId: vid,
              priceCents: Math.max(1, Math.round(listCents * l.factor)),
            });
          }
          if (chance(0.25)) {
            tierRows.push({
              variantId: vid,
              priceListId: null,
              minQuantity: per * 10,
              priceCents: Math.round(listCents * 0.95),
            });
            tierRows.push({
              variantId: vid,
              priceListId: null,
              minQuantity: per * 40,
              priceCents: Math.round(listCents * 0.9),
            });
          }
          if (attrId) attrValueRows.push({ variantId: vid, attributeId: attrId, value });
          if (material)
            attrValueRows.push({ variantId: vid, attributeId: attrCodes.get('material')!, value: material });
          if (g.icon === 'tisch' || g.icon === 'kochen') {
            attrValueRows.push({
              variantId: vid,
              attributeId: attrCodes.get('spuelmaschinenfest')!,
              value: chance(0.85) ? 'Ja' : 'Nein',
            });
          }
          variants.push({
            id: vid,
            sku,
            name: name + ' – ' + c.variants.label + ' ' + value,
            productId: pid,
            categoryId: cid,
            vatRate: c.vat ?? 19,
            per,
            min,
            list: listCents,
          });
        }
      }
      // Alternativen und Zubehör innerhalb der Kategorie
      for (let i = 0; i < catProducts.length - 1; i += 3) {
        relationRows.push({
          productId: catProducts[i]!,
          relatedProductId: catProducts[i + 1]!,
          type: 'alternative',
        });
        relationRows.push({
          productId: catProducts[i + 1]!,
          relatedProductId: catProducts[i]!,
          type: 'alternative',
        });
        if (catProducts[i + 2])
          relationRows.push({
            productId: catProducts[i]!,
            relatedProductId: catProducts[i + 2]!,
            type: 'accessory',
          });
      }
    }
  }
  await insertChunked(db, s.attributes, attrRows);
  // Kategorien: zuerst Hauptgruppen, dann Unterkategorien
  await insertChunked(
    db,
    s.categories,
    categoryRows.filter((c) => !c.parentId),
  );
  await insertChunked(
    db,
    s.categories,
    categoryRows.filter((c) => c.parentId),
  );
  await insertChunked(db, s.products, productRows);
  await insertChunked(db, s.productVariants, variantRows);
  await insertChunked(db, s.packagingUnits, packRows);
  await insertChunked(db, s.stockLevels, stockRows);
  await insertChunked(db, s.priceListItems, priceRows, 1000);
  await insertChunked(db, s.tierPrices, tierRows);
  await insertChunked(db, s.attributeValues, attrValueRows, 1000);
  await insertChunked(db, s.productMedia, mediaRows);
  await insertChunked(db, s.productRelations, relationRows);
  log(
    productRows.length +
      ' Produkte, ' +
      variantRows.length +
      ' Varianten, ' +
      (categoryRows.length - GROUPS.length) +
      ' Kategorien',
  );

  // Aktionen (aktiv, abgelaufen, geplant)
  const leafCats = categoryRows.filter((c) => c.parentId);
  await db.insert(s.promotions).values([
    {
      name: 'Winteraktion Kaffee −15 %',
      categoryId: leafCats.find((c) => c.name === 'Kaffee')!.id!,
      discountPercent: 15,
      validFrom: new Date(now - 10 * DAY),
      validTo: new Date(now + 25 * DAY),
    },
    {
      name: 'Reinigungswochen −10 %',
      categoryId: leafCats.find((c) => c.name === 'Flächenreinigung')!.id!,
      discountPercent: 10,
      validFrom: new Date(now - 3 * DAY),
      validTo: new Date(now + 11 * DAY),
    },
    {
      name: 'Restposten',
      variantId: variants[17]!.id,
      fixedPriceCents: Math.round(variants[17]!.list * 0.6),
      validFrom: new Date(now - 20 * DAY),
      validTo: new Date(now + 40 * DAY),
    },
    {
      name: 'Neukundenaktion Gläser',
      variantId: variants[Math.min(420, variants.length - 1)]!.id,
      discountPercent: 20,
      validFrom: new Date(now - 5 * DAY),
      validTo: new Date(now + 30 * DAY),
    },
    {
      name: 'Sommeraktion To-go',
      categoryId: leafCats.find((c) => c.name === 'Becher & Deckel')!.id!,
      discountPercent: 12,
      validFrom: new Date(now - 160 * DAY),
      validTo: new Date(now - 100 * DAY),
    },
    {
      name: 'Neujahrsaktion Besteck',
      categoryId: leafCats.find((c) => c.name === 'Besteck')!.id!,
      discountPercent: 8,
      validFrom: new Date(now + 25 * DAY),
      validTo: new Date(now + 55 * DAY),
    },
  ]);

  // ------------------------------------------------------------ Mitarbeitende
  type U = typeof s.users.$inferInsert;
  const userRows: U[] = [];
  const staffRoleRows: (typeof s.staffRoles.$inferInsert)[] = [];
  const mkUser = (
    u: Partial<U> & { email: string; firstName: string; lastName: string; kind: 'customer' | 'staff' },
    hash = syntheticHash,
  ): string => {
    const id = uuid();
    userRows.push({
      id,
      passwordHash: hash,
      phone: '+49 ' + faker.string.numeric(3) + ' ' + faker.string.numeric(7),
      createdAt: new Date(now - faker.number.int({ min: 60, max: 800 }) * DAY),
      lastLoginAt: chance(0.8)
        ? new Date(now - faker.number.int({ min: 0, max: 40 }) * DAY - faker.number.int({ min: 0, max: DAY }))
        : null,
      ...u,
    });
    return id;
  };
  const staff = { admin: [] as string[], inside: [] as string[], field: [] as string[] };
  const named: Record<string, string> = {};
  // interne Konten mit Schreibrecht (Passwort aus SEED_STAFF_PASSWORD, nicht veröffentlicht)
  named.admin = mkUser(
    { email: 'admin@nordgross.example', firstName: 'Katrin', lastName: 'Albers', kind: 'staff' },
    internalHash,
  );
  named.inside = mkUser(
    { email: 'innendienst@nordgross.example', firstName: 'Jonas', lastName: 'Petersen', kind: 'staff' },
    internalHash,
  );
  named.field = mkUser(
    { email: 'aussendienst@nordgross.example', firstName: 'Melanie', lastName: 'Hansen', kind: 'staff' },
    internalHash,
  );
  staffRoleRows.push(
    { userId: named.admin, role: 'admin' },
    { userId: named.inside, role: 'inside_sales' },
    { userId: named.field, role: 'field_sales' },
  );
  staff.admin.push(named.admin);
  staff.inside.push(named.inside);
  staff.field.push(named.field);
  // Demo-Konten (schreibgeschützt)
  named.demoAdmin = mkUser(
    {
      email: 'demo.admin@nordgross.example',
      firstName: 'Demo',
      lastName: 'Admin',
      kind: 'staff',
      isDemo: true,
    },
    demoHash,
  );
  named.demoInside = mkUser(
    {
      email: 'demo.innendienst@nordgross.example',
      firstName: 'Demo',
      lastName: 'Innendienst',
      kind: 'staff',
      isDemo: true,
    },
    demoHash,
  );
  named.demoField = mkUser(
    {
      email: 'demo.aussendienst@nordgross.example',
      firstName: 'Demo',
      lastName: 'Außendienst',
      kind: 'staff',
      isDemo: true,
    },
    demoHash,
  );
  staffRoleRows.push(
    { userId: named.demoAdmin, role: 'admin' },
    { userId: named.demoInside, role: 'inside_sales' },
    { userId: named.demoField, role: 'field_sales' },
  );
  staff.field.push(named.demoField);
  const staffPlan: [keyof typeof staff, 's' | 'a' | 'i' | 'f', number][] = [
    ['admin', 'a', 2],
    ['inside', 'i', 7],
    ['field', 'f', 10],
  ];
  for (const [bucket, , n] of staffPlan) {
    for (let i = 0; i < n; i++) {
      const fn = faker.person.firstName();
      const ln = faker.person.lastName();
      const id = mkUser({
        email: slugify(fn) + '.' + slugify(ln) + '@nordgross.example',
        firstName: fn,
        lastName: ln,
        kind: 'staff',
      });
      staffRoleRows.push({
        userId: id,
        role: bucket === 'admin' ? 'admin' : bucket === 'inside' ? 'inside_sales' : 'field_sales',
      });
      staff[bucket].push(id);
    }
  }

  // ------------------------------------------------------------ Kunden
  type C = typeof s.companies.$inferInsert & { id: string };
  const companyRows: C[] = [];
  const cuRows: (typeof s.companyUsers.$inferInsert)[] = [];
  const addrRows: (typeof s.addresses.$inferInsert)[] = [];
  const ccRows: (typeof s.costCenters.$inferInsert)[] = [];
  const budgetRows: (typeof s.budgets.$inferInsert)[] = [];
  const ruleRows: (typeof s.approvalRules.$inferInsert)[] = [];
  const creditRows: (typeof s.creditAccounts.$inferInsert)[] = [];
  const repRows: (typeof s.salesRepAssignments.$inferInsert)[] = [];
  const customerPriceRows: (typeof s.customerPrices.$inferInsert)[] = [];
  const contractRows: (typeof s.contractPrices.$inferInsert)[] = [];

  interface CompanyCtx {
    id: string;
    name: string;
    priceList: keyof typeof lists;
    users: { id: string; role: 'buyer' | 'approver' | 'admin' }[];
    shipping: { id: string; snap: Record<string, string> }[];
    billing: { id: string; snap: Record<string, string> };
    costCenters: string[];
    favorites: V[];
    customer: Map<string, number>;
    contract: Map<string, { priceCents: number; contractNumber: string }>;
    paymentTermDays: number;
    weight: number;
    hasRules: boolean;
  }
  const ctxs: CompanyCtx[] = [];
  const domains = new Set<string>();
  const featured = [
    {
      name: 'Hotel Seeblick GmbH',
      domain: 'seeblick-hotel.example',
      industry: 'Hotel',
      list: 'HOTEL' as const,
      city: 'Timmendorfer Strand',
      plz: '23669',
    },
    {
      name: 'Gasthaus Zur Linde OHG',
      domain: 'gasthaus-linde.example',
      industry: 'Restaurant',
      list: 'GASTRO' as const,
      city: 'Lüneburg',
      plz: '21335',
    },
    {
      name: 'Kantine Nordwerk AG',
      domain: 'kantine-nordwerk.example',
      industry: 'Kantine',
      list: 'STANDARD' as const,
      city: 'Bremen',
      plz: '28195',
    },
  ];

  for (let ci = 0; ci < COMPANIES; ci++) {
    const f = featured[ci];
    const type = f ? CUSTOMER_TYPES.find((t) => t.industry === f.industry)! : pick(CUSTOMER_TYPES);
    let name = f?.name ?? '';
    let domain = f?.domain ?? '';
    if (!f) {
      for (let tries = 0; tries < 50; tries++) {
        const city = pickCity()[0];
        const base = pick(type.prefix) + ' ' + (chance(0.6) ? pick(NAME_SUFFIX) : faker.person.lastName());
        name = base + (chance(0.3) ? ' ' + city : '') + ' ' + pick(type.legal);
        domain = slugify(base).slice(0, 30) + '.example';
        if (!domains.has(domain)) break;
      }
      if (domains.has(domain)) domain = 'kunde-' + ci + '.example';
    }
    domains.add(domain);
    const id = uuid();
    const listKey: keyof typeof lists =
      f?.list ?? (chance(0.55) ? 'STANDARD' : chance(0.6) ? 'GASTRO' : 'HOTEL');
    const status: 'active' | 'pending' | 'blocked' = f
      ? 'active'
      : ci >= COMPANIES - 4
        ? 'pending'
        : ci === COMPANIES - 5
          ? 'blocked'
          : 'active';
    const term = f ? terms[ci === 2 ? 1 : 2]! : pick(terms.slice(0, 4));
    const createdAt = new Date(
      now -
        (status === 'pending'
          ? faker.number.int({ min: 1, max: 6 })
          : faker.number.int({ min: 380, max: 1500 })) *
          DAY,
    );
    companyRows.push({
      id,
      customerNumber: 'K' + String(10001 + ci),
      name,
      legalForm: name.split(' ').slice(-1)[0],
      vatId: vatId(),
      commercialRegister: 'Amtsgericht ' + pickCity()[0] + ', HRB ' + faker.string.numeric(5),
      industry: type.industry,
      email: 'einkauf@' + domain,
      phone: '+49 ' + faker.string.numeric(3) + ' ' + faker.string.numeric(6),
      status,
      priceListId: status === 'pending' ? null : lists[listKey].id,
      paymentTermId: status === 'pending' ? null : term.id,
      requireApprovalAboveCents: null,
      createdAt,
      activatedAt: status === 'pending' ? null : new Date(createdAt.getTime() + 2 * DAY),
    });
    const street =
      (f ? pick(['Strandallee', 'Am Sande', 'Am Wall']) : faker.location.street()) +
      ' ' +
      faker.number.int({ min: 1, max: 140 });
    const home = pickCity();
    const plz = f?.plz ?? home[1];
    const city = f?.city ?? home[0];
    const billingId = uuid();
    const billingSnap = {
      label: 'Rechnungsadresse',
      recipient: name,
      street,
      postalCode: plz,
      city,
      country: 'DE',
    };
    addrRows.push({ id: billingId, companyId: id, type: 'billing', ...billingSnap, isDefault: true });
    const shipping: CompanyCtx['shipping'] = [];
    const nShip = f ? 3 : faker.number.int({ min: 1, max: 3 });
    for (let si = 0; si < nShip; si++) {
      const sid = uuid();
      const other = pickCity();
      const label =
        si === 0
          ? 'Hauptküche'
          : pick(['Bankettküche', 'Lager Nord', 'Filiale ' + other[0], 'Bar & Lounge', 'Frühstücksraum']);
      const branch = label.startsWith('Filiale ') ? other : ([city, plz] as const);
      const snap = {
        label,
        recipient: name + (si === 0 ? '' : ' – ' + label),
        street: si === 0 ? street : faker.location.street() + ' ' + faker.number.int({ min: 1, max: 99 }),
        postalCode: si === 0 ? plz : branch[1],
        city: si === 0 ? city : branch[0],
        country: 'DE',
      };
      addrRows.push({
        id: sid,
        companyId: id,
        type: 'shipping',
        ...snap,
        isDefault: si === 0,
        deliveryNotes: si === 0 ? 'Anlieferung über Hof, Mo–Fr 7–11 Uhr' : null,
      });
      shipping.push({ id: sid, snap });
    }
    // Kostenstellen + Budgets
    const ccNames =
      type.industry === 'Hotel'
        ? ['Küche', 'Bankett', 'Bar', 'Housekeeping', 'Frühstück']
        : ['Küche', 'Service', 'Reinigung', 'Verwaltung', 'Lager'];
    const costCenters: string[] = [];
    const nCc = f ? 4 : faker.number.int({ min: 2, max: 4 });
    for (let k = 0; k < nCc; k++) {
      const ccid = uuid();
      ccRows.push({ id: ccid, companyId: id, code: String(100 + k * 10), name: ccNames[k]! });
      costCenters.push(ccid);
      for (let m = 0; m < 4; m++) {
        const d = new Date(now);
        d.setUTCDate(1);
        d.setUTCMonth(d.getUTCMonth() - m);
        budgetRows.push({
          companyId: id,
          costCenterId: ccid,
          month: isoDate(d),
          amountCents: faker.number.int({ min: 15, max: 80 }) * 10000,
        });
      }
    }
    // Benutzer
    const users: CompanyCtx['users'] = [];
    const addCompanyUser = (role: 'buyer' | 'approver' | 'admin', overrides?: Partial<U>, hash?: string) => {
      const fn = overrides?.firstName ?? faker.person.firstName();
      const ln = overrides?.lastName ?? faker.person.lastName();
      const uid = mkUser(
        {
          email: overrides?.email ?? slugify(fn) + '.' + slugify(ln) + '@' + domain,
          firstName: fn,
          lastName: ln,
          kind: 'customer',
          ...overrides,
        },
        hash,
      );
      cuRows.push({
        userId: uid,
        companyId: id,
        role,
        jobTitle:
          role === 'admin'
            ? pick(['Geschäftsführung', 'Leitung Einkauf', 'Direktion'])
            : role === 'approver'
              ? pick(['Küchenchef', 'F&B-Manager', 'Betriebsleitung'])
              : pick(['Sous-Chef', 'Einkauf', 'Restaurantleitung', 'Hauswirtschaft']),
        orderLimitCents: role === 'buyer' ? pick([50000, 100000, 150000, null]) : null,
        defaultCostCenterId: costCenters[0]!,
      });
      users.push({ id: uid, role });
      return uid;
    };
    if (ci === 0) {
      named.custAdmin = addCompanyUser(
        'admin',
        { email: 'kundenadmin@seeblick-hotel.example', firstName: 'Birte', lastName: 'Jacobsen' },
        internalHash,
      );
      named.custApprover = addCompanyUser(
        'approver',
        { email: 'freigabe@seeblick-hotel.example', firstName: 'Lars', lastName: 'Thomsen' },
        internalHash,
      );
      named.custBuyer = addCompanyUser(
        'buyer',
        { email: 'einkauf@seeblick-hotel.example', firstName: 'Svenja', lastName: 'Möller' },
        internalHash,
      );
      cuRows[cuRows.length - 1]!.orderLimitCents = 100000;
      named.demoBuyer = addCompanyUser(
        'buyer',
        {
          email: 'demo.einkauf@seeblick-hotel.example',
          firstName: 'Demo',
          lastName: 'Einkauf',
          isDemo: true,
        },
        demoHash,
      );
      cuRows[cuRows.length - 1]!.orderLimitCents = 100000;
      named.demoApprover = addCompanyUser(
        'approver',
        {
          email: 'demo.freigabe@seeblick-hotel.example',
          firstName: 'Demo',
          lastName: 'Freigabe',
          isDemo: true,
        },
        demoHash,
      );
      named.demoCustAdmin = addCompanyUser(
        'admin',
        {
          email: 'demo.kundenadmin@seeblick-hotel.example',
          firstName: 'Demo',
          lastName: 'Kundenadmin',
          isDemo: true,
        },
        demoHash,
      );
      addCompanyUser('buyer');
    } else if (ci === 1) {
      addCompanyUser('admin');
      named.lindeBuyer = addCompanyUser(
        'buyer',
        { email: 'einkauf@gasthaus-linde.example', firstName: 'Tobias', lastName: 'Krüger' },
        internalHash,
      );
      named.demoLinde = addCompanyUser(
        'buyer',
        {
          email: 'demo.einkauf@gasthaus-linde.example',
          firstName: 'Demo',
          lastName: 'Einkauf Linde',
          isDemo: true,
        },
        demoHash,
      );
      addCompanyUser('approver');
    } else if (ci === 2) {
      addCompanyUser('admin');
      addCompanyUser('approver');
      named.nordwerkBuyer = addCompanyUser(
        'buyer',
        { email: 'einkauf@kantine-nordwerk.example', firstName: 'Ayşe', lastName: 'Demir' },
        internalHash,
      );
      named.demoNordwerk = addCompanyUser(
        'buyer',
        {
          email: 'demo.einkauf@kantine-nordwerk.example',
          firstName: 'Demo',
          lastName: 'Einkauf Nordwerk',
          isDemo: true,
        },
        demoHash,
      );
      addCompanyUser('buyer');
    } else {
      addCompanyUser('admin');
      if (chance(0.8)) addCompanyUser('approver');
      const nb = faker.number.int({ min: 0, max: 3 });
      for (let b = 0; b < nb; b++) addCompanyUser('buyer');
    }
    // Freigaberegeln
    const hasRules = f ? ci !== 2 : chance(0.5);
    if (hasRules) {
      ruleRows.push({
        companyId: id,
        name: 'Bestellungen ab 2.500 €',
        minOrderCents: 250000,
        whenBudgetExceeded: false,
      });
      ruleRows.push({
        companyId: id,
        name: 'Budget der Kostenstelle überschritten',
        minOrderCents: null,
        whenBudgetExceeded: true,
      });
    }
    // Kreditrahmen (wird nach den Bestellungen an die Auslastung angepasst)
    creditRows.push({ companyId: id, limitCents: faker.number.int({ min: 10, max: 60 }) * 100000 });
    // Außendienst
    if (status !== 'pending') {
      const rep = ci < 25 ? (ci % 2 === 0 ? named.demoField : named.field) : pick(staff.field);
      repRows.push({ userId: rep, companyId: id, since: isoDate(new Date(createdAt.getTime() + 3 * DAY)) });
    }
    // Lieblingssortiment, Kunden- und Vertragspreise
    const favorites = faker.helpers.arrayElements(variants, f ? 60 : faker.number.int({ min: 20, max: 45 }));
    const customer = new Map<string, number>();
    const contract = new Map<string, { priceCents: number; contractNumber: string }>();
    const nCustomer = f
      ? ci === 0
        ? 40
        : ci === 1
          ? 15
          : 0
      : chance(0.3)
        ? faker.number.int({ min: 3, max: 12 })
        : 0;
    for (const v of favorites.slice(0, nCustomer)) {
      const price = Math.round(v.list * lists[listKey].factor * faker.number.float({ min: 0.82, max: 0.93 }));
      customer.set(v.id, price);
      customerPriceRows.push({ companyId: id, variantId: v.id, priceCents: price });
    }
    const nContract = ci === 0 ? 12 : f ? 0 : chance(0.12) ? faker.number.int({ min: 2, max: 6 }) : 0;
    const contractNumber = 'RV-' + (2026 - (ci % 2)) + '-' + String(100 + ci);
    for (const v of favorites.slice(nCustomer, nCustomer + nContract)) {
      const price = Math.round(v.list * faker.number.float({ min: 0.72, max: 0.82 }));
      contract.set(v.id, { priceCents: price, contractNumber });
      contractRows.push({
        companyId: id,
        variantId: v.id,
        contractNumber,
        priceCents: price,
        validFrom: isoDate(new Date(now - 200 * DAY)),
        validTo: isoDate(new Date(now + 165 * DAY)),
      });
    }
    ctxs.push({
      id,
      name,
      priceList: listKey,
      users,
      shipping,
      billing: { id: billingId, snap: billingSnap },
      costCenters,
      favorites,
      customer,
      contract,
      paymentTermDays: term.netDays || 14,
      weight: f ? 1.6 : faker.number.float({ min: 0.4, max: 1.3 }),
      hasRules,
    });
  }
  await insertChunked(db, s.users, userRows);
  await insertChunked(db, s.staffRoles, staffRoleRows);
  await insertChunked(db, s.companies, companyRows);
  await insertChunked(db, s.costCenters, ccRows);
  await insertChunked(db, s.companyUsers, cuRows);
  await insertChunked(db, s.addresses, addrRows);
  await insertChunked(db, s.budgets, budgetRows);
  await insertChunked(db, s.approvalRules, ruleRows);
  await insertChunked(db, s.creditAccounts, creditRows);
  await insertChunked(db, s.salesRepAssignments, repRows);
  await insertChunked(db, s.customerPrices, customerPriceRows);
  await insertChunked(db, s.contractPrices, contractRows);
  log(companyRows.length + ' Kunden, ' + userRows.length + ' Benutzer');

  // ------------------------------------------------------------ Bestellungen & Folgebelege
  const seq = new Map<string, number>();
  const nextNo = (prefix: string, d: Date) => {
    const key = prefix + '-' + d.getUTCFullYear();
    const n = (seq.get(key) ?? 0) + 1;
    seq.set(key, n);
    return key + '-' + String(n).padStart(6, '0');
  };
  const orderRows: (typeof s.orders.$inferInsert)[] = [];
  const itemRows: (typeof s.orderItems.$inferInsert)[] = [];
  const histRows: (typeof s.orderStatusHistory.$inferInsert)[] = [];
  const apprRows: (typeof s.approvalRequests.$inferInsert)[] = [];
  const shipRows: (typeof s.shipments.$inferInsert)[] = [];
  const shipItemRows: (typeof s.shipmentItems.$inferInsert)[] = [];
  const invRows: (typeof s.invoices.$inferInsert)[] = [];
  const invItemRows: (typeof s.invoiceItems.$inferInsert)[] = [];
  const backRows: (typeof s.backorders.$inferInsert)[] = [];
  const auditRows: (typeof s.auditEvents.$inferInsert)[] = [];
  const completedOrders: {
    id: string;
    companyId: string;
    placedBy: string;
    items: { id: string; qty: number }[];
    date: Date;
    invoiceId: string | null;
  }[] = [];
  const orderEvents: { date: Date; orderId: string; companyId: string }[] = [];

  type St = (typeof s.orders.$inferInsert)['status'];
  const pickStatus = (ageDays: number, ctx: CompanyCtx): St => {
    const r = faker.number.float({ min: 0, max: 1 });
    if (ageDays > 30)
      return r < 0.86
        ? 'completed'
        : r < 0.92
          ? 'cancelled'
          : r < 0.95 && ctx.hasRules
            ? 'rejected'
            : 'completed';
    if (ageDays > 7)
      return r < 0.4
        ? 'completed'
        : r < 0.65
          ? 'shipped'
          : r < 0.8
            ? 'partially_shipped'
            : r < 0.9
              ? 'confirmed'
              : r < 0.95
                ? 'cancelled'
                : 'completed';
    if (r < 0.22) return 'submitted';
    if (r < 0.4) return 'confirmed';
    if (r < 0.56) return ctx.hasRules ? 'pending_approval' : 'submitted';
    if (r < 0.62) return 'credit_hold';
    if (r < 0.67) return 'awaiting_prepayment';
    if (r < 0.8) return 'partially_shipped';
    if (r < 0.93) return 'shipped';
    return ctx.hasRules ? 'rejected' : 'cancelled';
  };
  const carriers = ['DHL', 'DPD', 'GLS', 'Spedition', 'Eigene Tour'];

  for (const ctx of ctxs) {
    const company = companyRows.find((c) => c.id === ctx.id)!;
    if (company.status === 'pending') continue;
    const n = Math.round(faker.number.int({ min: ORD_MIN, max: ORD_MAX }) * ctx.weight);
    for (let k = 0; k < n; k++) {
      // jüngere Bestellungen häufiger
      const ageDays = Math.floor(Math.pow(faker.number.float({ min: 0, max: 1 }), 1.6) * 360);
      const created = new Date(now - ageDays * DAY - faker.number.int({ min: 5, max: 36_000 }) * 1000);
      let status = pickStatus(ageDays, ctx);
      if (k === 0 && ctx.id === ctxs[0]!.id) status = 'pending_approval';
      if (k === 1 && ctx.id === ctxs[0]!.id) status = 'partially_shipped';
      const placer =
        ctx.id === ctxs[0]!.id && k < 12
          ? k % 2 === 0
            ? named.demoBuyer!
            : named.custBuyer!
          : pick(ctx.users).id;
      const byRep = chance(0.12) ? (repRows.find((r) => r.companyId === ctx.id)?.userId ?? null) : null;
      const orderId = uuid();
      const lines = faker.helpers.arrayElements(ctx.favorites, faker.number.int({ min: 2, max: 9 }));
      const items = lines.map((v, idx) => {
        const qty = Math.max(v.min, v.per * faker.number.int({ min: 1, max: 6 }));
        const listCents = Math.round(v.list * lists[ctx.priceList].factor);
        const cand: PriceCandidates = {
          listPriceCents: listCents,
          tiers: [],
          customerPriceCents: ctx.customer.get(v.id) ?? null,
          contract: ctx.contract.get(v.id) ?? null,
          promotion: null,
        };
        const price = resolvePrice(cand, qty)!;
        return {
          id: uuid(),
          orderId,
          position: idx + 1,
          variantId: v.id,
          sku: v.sku,
          name: v.name,
          quantity: qty,
          shippedQuantity: 0,
          unitPriceCents: price.unitPriceCents,
          priceSource: price.source,
          vatRate: v.vatRate,
          lineNetCents: price.unitPriceCents * qty,
        };
      });
      const sum = totals(items);
      const ship = pick(ctx.shipping);
      const prepay = status === 'awaiting_prepayment';
      const orderNumber = nextNo('BP', created);
      // Lieferungen
      let shippedAt: Date | null = null;
      if (['partially_shipped', 'shipped', 'completed'].includes(status!)) {
        const nShip = status === 'partially_shipped' ? 1 : chance(0.25) ? 2 : 1;
        const shipDates = [1, 4]
          .slice(0, nShip)
          .map(
            (d) =>
              new Date(
                Math.min(
                  now - 3600_000,
                  created.getTime() + (d + faker.number.int({ min: 0, max: 2 })) * DAY,
                ),
              ),
          );
        for (let si = 0; si < nShip; si++) {
          const shId = uuid();
          const shDate = shipDates[si]!;
          shippedAt = shDate;
          const lineQty = items.map((it) => {
            if (status === 'partially_shipped')
              return si === 0 ? Math.floor(it.quantity / 2 / Math.max(1, 1)) : 0;
            if (nShip === 2)
              return si === 0 ? Math.ceil(it.quantity / 2) : it.quantity - Math.ceil(it.quantity / 2);
            return it.quantity;
          });
          const shipped = items.map((it, i) => ({ it, q: lineQty[i]! })).filter((x) => x.q > 0);
          if (shipped.length === 0) continue;
          const delivered = status === 'completed' || (status === 'shipped' && chance(0.5));
          shipRows.push({
            id: shId,
            shipmentNumber: nextNo('LS', shDate),
            orderId,
            carrier: pick(carriers),
            trackingNumber: chance(0.8) ? faker.string.numeric(14) : null,
            status: delivered ? 'delivered' : 'shipped',
            shippedAt: shDate,
            // Zustellung liegt nie in der Zukunft
            deliveredAt: delivered
              ? new Date(
                  Math.min(now - 600_000, shDate.getTime() + faker.number.int({ min: 1, max: 3 }) * DAY),
                )
              : null,
            createdById: pick(staff.inside),
            createdAt: shDate,
          });
          for (const x of shipped) {
            x.it.shippedQuantity += x.q;
            shipItemRows.push({ shipmentId: shId, orderItemId: x.it.id, quantity: x.q });
          }
          const invLines = shipped.map((x) => ({
            orderItemId: x.it.id,
            sku: x.it.sku,
            name: x.it.name,
            quantity: x.q,
            unitPriceCents: x.it.unitPriceCents,
            vatRate: x.it.vatRate,
            lineNetCents: x.it.unitPriceCents * x.q,
          }));
          const isum = totals(invLines);
          const invId = uuid();
          const due = new Date(shDate.getTime() + ctx.paymentTermDays * DAY);
          const overdueAllowed = ctx.id === ctxs[2]!.id || chance(0.07);
          const paid = due.getTime() < now - 3 * DAY ? !overdueAllowed : chance(0.15);
          invRows.push({
            id: invId,
            invoiceNumber: nextNo('RE', shDate),
            companyId: ctx.id,
            orderId,
            shipmentId: shId,
            status: paid ? 'paid' : 'open',
            issueDate: isoDate(shDate),
            dueDate: isoDate(due),
            netCents: isum.netCents,
            vatCents: isum.vatCents,
            grossCents: isum.grossCents,
            paidAt: paid
              ? new Date(Math.min(now - DAY, due.getTime() - faker.number.int({ min: 0, max: 8 }) * DAY))
              : null,
            billingAddress: ctx.billing.snap,
            createdAt: shDate,
          });
          for (const l of invLines) invItemRows.push({ ...l, invoiceId: invId });
          if (status === 'completed' && si === nShip - 1) {
            completedOrders.push({
              id: orderId,
              companyId: ctx.id,
              placedBy: placer,
              items: items.map((i) => ({ id: i.id, qty: i.shippedQuantity })),
              date: shDate,
              invoiceId: invId,
            });
          }
        }
        if (status === 'partially_shipped') {
          for (const it of items) {
            if (it.quantity > it.shippedQuantity) {
              backRows.push({
                orderItemId: it.id,
                quantity: it.quantity - it.shippedQuantity,
                expectedDate: isoDate(new Date(now + faker.number.int({ min: 2, max: 14 }) * DAY)),
                createdAt: shippedAt ?? created,
              });
            }
          }
        }
      }
      itemRows.push(...items);
      orderRows.push({
        id: orderId,
        orderNumber,
        companyId: ctx.id,
        placedById: placer,
        placedByRepId: byRep,
        status,
        paymentMethod: prepay ? 'prepayment' : 'invoice',
        customerReference: chance(0.6)
          ? pick(['Bestellung ', 'KW ', 'Event ', 'Nachbestellung ', 'PO-']) + faker.string.numeric(4)
          : null,
        costCenterId: pick(ctx.costCenters),
        shippingAddressId: ship.id,
        billingAddressId: ctx.billing.id,
        shippingAddress: ship.snap,
        billingAddress: ctx.billing.snap,
        requestedDeliveryDate: chance(0.4)
          ? isoDate(new Date(created.getTime() + faker.number.int({ min: 2, max: 10 }) * DAY))
          : null,
        note: chance(0.15)
          ? pick([
              'Bitte vor 10 Uhr liefern.',
              'Lieferung an Hintereingang.',
              'Teillieferung erwünscht.',
              'Ware für Bankett am Wochenende.',
            ])
          : null,
        netCents: sum.netCents,
        vatCents: sum.vatCents,
        grossCents: sum.grossCents,
        agbAcceptedAt: created,
        erpReference: ['confirmed', 'partially_shipped', 'shipped', 'completed'].includes(status!)
          ? 'ERP-' + faker.string.numeric(7)
          : null,
        exportedAt: ['confirmed', 'partially_shipped', 'shipped', 'completed'].includes(status!)
          ? new Date(created.getTime() + 600_000)
          : null,
        createdAt: created,
        updatedAt: shippedAt ?? created,
      });
      // Verlauf
      const actorInside = pick(staff.inside);
      const h = (to: St, at: Date, actor: string | null, comment?: string, from?: St) =>
        histRows.push({
          orderId,
          fromStatus: from ?? null,
          toStatus: to!,
          actorId: actor,
          comment: comment ?? null,
          createdAt: at,
        });
      const needsApproval =
        ctx.hasRules &&
        (status === 'pending_approval' ||
          status === 'rejected' ||
          (sum.netCents >= 250000 && status !== 'cancelled'));
      if (needsApproval) {
        h('pending_approval', created, placer, 'Bestellung eingegangen – wartet auf Freigabe');
        const approver = ctx.users.find((u) => u.role !== 'buyer' && u.id !== placer)?.id ?? null;
        const decided = status !== 'pending_approval';
        apprRows.push({
          orderId,
          companyId: ctx.id,
          requestedById: placer,
          reasons:
            sum.netCents >= 250000
              ? ['Regel „Bestellungen ab 2.500 €“: Bestellwert ab 2.500,00 €']
              : ['Regel „Budget der Kostenstelle überschritten“: Monatsbudget überschritten'],
          status: !decided ? 'pending' : status === 'rejected' ? 'rejected' : 'approved',
          decidedById: decided ? approver : null,
          decidedAt: decided ? new Date(created.getTime() + 5 * 3600_000) : null,
          comment: status === 'rejected' ? 'Bitte über Rahmenvertrag bestellen.' : null,
          createdAt: created,
        });
        if (decided && status !== 'rejected')
          h(
            'submitted',
            new Date(created.getTime() + 5 * 3600_000),
            approver,
            'Freigegeben',
            'pending_approval',
          );
        if (status === 'rejected')
          h(
            'rejected',
            new Date(created.getTime() + 5 * 3600_000),
            approver,
            'Bitte über Rahmenvertrag bestellen.',
            'pending_approval',
          );
      } else if (status === 'credit_hold') {
        h('credit_hold', created, placer, 'Kreditrahmen überschritten');
      } else if (status === 'awaiting_prepayment') {
        h('awaiting_prepayment', created, placer, 'Bestellung eingegangen – Zahlung per Vorkasse');
      } else if (status !== 'rejected') {
        h('submitted', created, placer, 'Bestellung eingegangen');
      }
      const confirmedAt = new Date(created.getTime() + 8 * 3600_000);
      if (['confirmed', 'partially_shipped', 'shipped', 'completed'].includes(status!))
        h('confirmed', confirmedAt, actorInside, 'Auftrag bestätigt', 'submitted');
      if (status === 'partially_shipped')
        h('partially_shipped', shippedAt ?? confirmedAt, actorInside, 'Teillieferung', 'confirmed');
      if (status === 'shipped' || status === 'completed')
        h('shipped', shippedAt ?? confirmedAt, actorInside, 'Versandt', 'confirmed');
      if (status === 'completed')
        h(
          'completed',
          new Date((shippedAt ?? confirmedAt).getTime() + 2 * DAY),
          actorInside,
          'Vollständig zugestellt',
          'shipped',
        );
      if (status === 'cancelled')
        h(
          'cancelled',
          new Date(created.getTime() + 3 * 3600_000),
          placer,
          pick(['Doppelt bestellt', 'Veranstaltung abgesagt', 'Falscher Artikel gewählt']),
          'submitted',
        );
      orderEvents.push({ date: created, orderId, companyId: ctx.id });
    }
  }
  // Belegnummern chronologisch vergeben (Kunden werden nacheinander erzeugt, Nummern sollen aber mit dem Datum steigen)
  const renumber = <R>(
    rows: R[],
    get: (r: R) => string,
    set: (r: R, v: string) => void,
    date: (r: R) => number,
  ) => {
    const sorted = [...rows].sort((a, b) => date(a) - date(b));
    const byYear = new Map<string, string[]>();
    for (const r of sorted) {
      const no = get(r);
      const key = no.slice(0, no.lastIndexOf('-'));
      byYear.set(key, [...(byYear.get(key) ?? []), no]);
    }
    for (const list of byYear.values()) list.sort();
    for (const r of sorted) {
      const no = get(r);
      set(r, byYear.get(no.slice(0, no.lastIndexOf('-')))!.shift()!);
    }
  };
  renumber(
    orderRows,
    (r) => r.orderNumber!,
    (r, v) => (r.orderNumber = v),
    (r) => (r.createdAt as Date).getTime(),
  );
  renumber(
    shipRows,
    (r) => r.shipmentNumber!,
    (r, v) => (r.shipmentNumber = v),
    (r) => new Date(r.createdAt as Date).getTime(),
  );
  renumber(
    invRows,
    (r) => r.invoiceNumber!,
    (r, v) => (r.invoiceNumber = v),
    (r) => new Date(r.issueDate as string).getTime(),
  );
  await insertChunked(db, s.orders, orderRows);
  await insertChunked(db, s.orderItems, itemRows, 800);
  await insertChunked(db, s.orderStatusHistory, histRows, 800);
  await insertChunked(db, s.approvalRequests, apprRows);
  await insertChunked(db, s.shipments, shipRows);
  await insertChunked(db, s.shipmentItems, shipItemRows, 800);
  await insertChunked(db, s.invoices, invRows);
  await insertChunked(db, s.invoiceItems, invItemRows, 800);
  await insertChunked(db, s.backorders, backRows);
  log(
    orderRows.length + ' Bestellungen, ' + itemRows.length + ' Positionen, ' + invRows.length + ' Rechnungen',
  );

  // ------------------------------------------------------------ Retouren & Gutschriften
  const retRows: (typeof s.returnRequests.$inferInsert)[] = [];
  const retItemRows: (typeof s.returnItems.$inferInsert)[] = [];
  const cnRows: (typeof s.creditNotes.$inferInsert)[] = [];
  const reasons = ['damaged', 'wrong_item', 'defective', 'not_needed', 'other'] as const;
  const reasonText: Record<(typeof reasons)[number], string> = {
    damaged: 'Ware beim Transport beschädigt, Karton eingedrückt, mehrere Teile zerbrochen.',
    wrong_item: 'Falsche Größe geliefert – bestellt war eine andere Variante.',
    defective: 'Gerät funktioniert nach kurzer Zeit nicht mehr, Fehlerbeschreibung anbei.',
    not_needed: 'Veranstaltung wurde abgesagt, Ware originalverpackt.',
    other: 'Menge stimmt nicht mit dem Lieferschein überein.',
  };
  // Demo-Kunde bekommt garantiert zwei Reklamationen (eine offen, eine gutgeschrieben)
  const demoCompleted = completedOrders.filter((o) => o.companyId === ctxs[0]!.id).slice(0, 2);
  const otherCompleted = completedOrders.filter((o) => !demoCompleted.includes(o));
  const returnSources = [
    ...demoCompleted,
    ...faker.helpers.arrayElements(otherCompleted, Math.min(68, otherCompleted.length)),
  ];
  for (const [ri, co] of returnSources.entries()) {
    const rid = uuid();
    const it = pick(co.items);
    const qty = Math.max(1, Math.floor(it.qty / 3));
    const reason = pick(reasons);
    const r = faker.number.float({ min: 0, max: 1 });
    const createdAt = new Date(
      Math.min(now - 3600_000, co.date.getTime() + faker.number.int({ min: 2, max: 10 }) * DAY),
    );
    const forced = ri < demoCompleted.length ? (ri === 0 ? 'requested' : 'credited') : null;
    // Entscheidungen liegen nie in der Zukunft
    const status =
      forced ??
      (createdAt.getTime() + 2 * DAY > now || r < 0.18 ? 'requested' : r < 0.85 ? 'credited' : 'rejected');
    retRows.push({
      id: rid,
      returnNumber: nextNo('RT', createdAt),
      companyId: co.companyId,
      orderId: co.id,
      requestedById: co.placedBy,
      reason,
      description: reasonText[reason],
      status,
      decidedById: status === 'requested' ? null : pick(staff.inside),
      decisionNote:
        status === 'credited'
          ? 'Gutschrift erteilt, Ware bitte zur Abholung bereitstellen.'
          : status === 'rejected'
            ? 'Reklamationsfrist überschritten.'
            : null,
      decidedAt:
        status === 'requested' ? null : new Date(Math.min(now - 1800_000, createdAt.getTime() + 2 * DAY)),
      createdAt,
    });
    retItemRows.push({ returnRequestId: rid, orderItemId: it.id, quantity: qty });
    if (status === 'credited') {
      const oi = itemRows.find((x) => x.id === it.id)!;
      const t = totals([{ lineNetCents: oi.unitPriceCents * qty, vatRate: oi.vatRate }]);
      const d = new Date(Math.min(now - 1800_000, createdAt.getTime() + 2 * DAY));
      cnRows.push({
        creditNoteNumber: nextNo('GS', d),
        companyId: co.companyId,
        returnRequestId: rid,
        invoiceId: co.invoiceId,
        netCents: t.netCents,
        vatCents: t.vatCents,
        grossCents: t.grossCents,
        issueDate: isoDate(d),
        createdAt: d,
      });
    }
  }
  await insertChunked(db, s.returnRequests, retRows);
  await insertChunked(db, s.returnItems, retItemRows);
  await insertChunked(db, s.creditNotes, cnRows);

  // ------------------------------------------------------------ Angebote
  const qrRows: (typeof s.quoteRequests.$inferInsert)[] = [];
  const qriRows: (typeof s.quoteRequestItems.$inferInsert)[] = [];
  const qRows: (typeof s.quotes.$inferInsert)[] = [];
  const qiRows: (typeof s.quoteItems.$inferInsert)[] = [];
  const activeCtx = ctxs.filter((c) => companyRows.find((x) => x.id === c.id)!.status === 'active');
  for (let i = 0; i < 100; i++) {
    const ctx = i < 6 ? ctxs[0]! : pick(activeCtx);
    const createdAt = new Date(now - faker.number.int({ min: 0, max: 120 }) * DAY);
    const qrid = uuid();
    const lines = faker.helpers
      .arrayElements(ctx.favorites, faker.number.int({ min: 1, max: 4 }))
      .map((v) => ({
        v,
        qty: v.per * faker.number.int({ min: 20, max: 80 }),
      }));
    const r = faker.number.float({ min: 0, max: 1 });
    const qrStatus = i < 3 ? 'open' : r < 0.2 ? 'open' : r < 0.55 ? 'answered' : 'closed';
    qrRows.push({
      id: qrid,
      requestNumber: nextNo('AA', createdAt),
      companyId: ctx.id,
      requestedById: i < 3 ? named.demoBuyer! : pick(ctx.users).id,
      message: pick([
        'Wir planen ein Sommerfest mit 400 Gästen und benötigen größere Mengen.',
        'Bitte um Angebot für die Neueröffnung unserer Filiale.',
        'Jahresbedarf für das kommende Geschäftsjahr – bitte Staffelpreise angeben.',
        'Können Sie uns für diese Mengen einen Sonderpreis machen?',
        'Für unser Weihnachtsbuffet brauchen wir die Artikel bis Mitte Dezember.',
        'Wir stellen unsere Kantine auf Mehrweg um und suchen ein Gesamtangebot.',
        'Bitte Preis bei Abnahme ganzer Kartons bzw. Paletten angeben.',
        'Unsere Hochzeitssaison beginnt im Mai – wir benötigen Tischwäsche und Gläser.',
        'Angebot bitte inklusive Lieferung an zwei Standorte.',
      ]),
      status: qrStatus,
      createdAt,
    });
    for (const l of lines)
      qriRows.push({
        quoteRequestId: qrid,
        variantId: l.v.id,
        quantity: l.qty,
        targetPriceCents: chance(0.4) ? Math.round(l.v.list * 0.8) : null,
      });
    if (qrStatus !== 'open') {
      const qd = new Date(createdAt.getTime() + 2 * DAY);
      const validUntil = new Date(qd.getTime() + 30 * DAY);
      const expired = validUntil.getTime() < now;
      const items = lines.map((l) => ({
        variantId: l.v.id,
        quantity: l.qty,
        unitPriceCents: Math.round(l.v.list * faker.number.float({ min: 0.74, max: 0.86 })),
      }));
      const qStatus =
        qrStatus === 'answered' ? (expired ? 'expired' : 'sent') : chance(0.75) ? 'accepted' : 'declined';
      const qid = uuid();
      const acceptedOrder =
        qStatus === 'accepted'
          ? orderRows.find((o) => o.companyId === ctx.id && o.status === 'completed')
          : undefined;
      qRows.push({
        id: qid,
        quoteNumber: nextNo('AN', qd),
        quoteRequestId: qrid,
        companyId: ctx.id,
        createdById: pick([...staff.inside, ...staff.field]),
        status: qStatus,
        validUntil: isoDate(validUntil),
        note: 'Preise gelten für die angefragten Mengen, Lieferung frei Haus.',
        netCents: items.reduce((a, b) => a + b.quantity * b.unitPriceCents, 0),
        acceptedAt: qStatus === 'accepted' ? new Date(qd.getTime() + 3 * DAY) : null,
        orderId: acceptedOrder?.id ?? null,
        createdAt: qd,
      });
      for (const it of items) qiRows.push({ ...it, quoteId: qid });
    }
  }
  await insertChunked(db, s.quoteRequests, qrRows);
  await insertChunked(db, s.quoteRequestItems, qriRows);
  await insertChunked(db, s.quotes, qRows);
  await insertChunked(db, s.quoteItems, qiRows);

  // ------------------------------------------------------------ Außendienst-Besuche
  const visitRows: (typeof s.visitNotes.$inferInsert)[] = [];
  const visitTemplates: readonly (readonly [string, string])[] = [
    [
      'Quartalsgespräch',
      'Küchenchef zufrieden mit Lieferzeiten. Interesse an Mehrweg-To-go-Lösungen, Muster beim nächsten Termin mitbringen.',
    ],
    [
      'Jahresgespräch Konditionen',
      'Budget für Q1 wird erhöht. Neue Kostenstelle für Bankett angelegt. Angebot für Chafing Dishes vorbereiten.',
    ],
    [
      'Reklamation vor Ort geklärt',
      'Bruchquote bei Gläsern hoch – alternative Serie aus gehärtetem Glas vorgestellt. Gutschrift für zwei Kartons veranlasst.',
    ],
    [
      'Portal-Einführung',
      'Umstellung auf Bestellung über das Portal besprochen, zwei weitere Benutzer werden eingeladen. Freigabe ab 1.000 € netto gewünscht.',
    ],
    [
      'Neue Saisonkarte besprochen',
      'Spargelsaison geplant: Bedarf an Servierplatten und Sauciers steigt. Liefertermine bis Mitte April abstimmen.',
    ],
    [
      'Vorstellung Reinigungssortiment',
      'Hygieneplan der Küche durchgesehen. Konzentrat statt Fertiglösung spart rund 15 % – Testkanister hinterlassen.',
    ],
    [
      'Bedarf Bankettsaison',
      'Weihnachtsfeiern ab KW 48 ausgebucht. Zusätzliche Tischwäsche und Einweg-Besteck für Außer-Haus-Catering anbieten.',
    ],
    [
      'Wettbewerbsangebot',
      'Kunde hat günstigeres Angebot für Servietten vorliegen. Prüfen, ob Kundenpreis bei Abnahme ganzer Paletten möglich ist.',
    ],
    [
      'Neueröffnung Filiale',
      'Zweiter Standort eröffnet im Frühjahr. Erstausstattung Küche und Bar kalkulieren, Lieferadresse wird nachgereicht.',
    ],
    [
      'Lieferprobleme',
      'Zwei Teillieferungen im letzten Monat. Rückstände erklärt, Ausweichartikel angeboten. Kunde vorerst zufrieden.',
    ],
    [
      'Nachhaltigkeit',
      'Gast-Feedback zu Plastik: Umstellung auf Bagasse-Schalen und Holzbesteck gewünscht. Musterpaket bestellt.',
    ],
    [
      'Kennenlernen neuer Küchenchef',
      'Neuer Küchenchef seit diesem Monat. Sortiment vorgestellt, Bestellvorlage für den Wochenbedarf gemeinsam angelegt.',
    ],
  ];
  for (const r of repRows) {
    const n = faker.number.int({ min: 1, max: 6 });
    const picks = faker.helpers.arrayElements(visitTemplates, n);
    for (let i = 0; i < n; i++) {
      const visitedAt = new Date(now - faker.number.int({ min: 1, max: 300 }) * DAY);
      const [subject, body] = picks[i]!;
      visitRows.push({
        companyId: r.companyId,
        repId: r.userId,
        visitedAt,
        subject,
        body,
        followUpDate:
          i === 0 && chance(0.6) ? new Date(now + faker.number.int({ min: -3, max: 20 }) * DAY) : null,
        createdAt: visitedAt,
      });
    }
  }
  await insertChunked(db, s.visitNotes, visitRows);

  // ------------------------------------------------------------ Bestelllisten & Warenkörbe
  const tplRows: (typeof s.orderTemplates.$inferInsert)[] = [];
  const tplItemRows: (typeof s.orderTemplateItems.$inferInsert)[] = [];
  for (const ctx of activeCtx) {
    const n = ctx.id === ctxs[0]!.id ? 4 : faker.number.int({ min: 0, max: 2 });
    const names = faker.helpers.arrayElements(
      [
        'Wochenbedarf Küche',
        'Reinigung monatlich',
        'Frühstücksbuffet',
        'Bar-Grundausstattung',
        'To-go Nachschub',
        'Bankett Standard',
      ],
      n,
    );
    for (let i = 0; i < n; i++) {
      const tid = uuid();
      tplRows.push({
        id: tid,
        companyId: ctx.id,
        createdById: ctx.id === ctxs[0]!.id ? named.demoBuyer! : pick(ctx.users).id,
        name: names[i]!,
        isShared: chance(0.7),
      });
      for (const v of faker.helpers.arrayElements(ctx.favorites, faker.number.int({ min: 4, max: 12 }))) {
        tplItemRows.push({
          templateId: tid,
          variantId: v.id,
          quantity: Math.max(v.min, v.per * faker.number.int({ min: 1, max: 4 })),
        });
      }
    }
  }
  await insertChunked(db, s.orderTemplates, tplRows);
  await insertChunked(db, s.orderTemplateItems, tplItemRows);

  const cartRows: (typeof s.carts.$inferInsert)[] = [];
  const cartItemRows: (typeof s.cartItems.$inferInsert)[] = [];
  const cartUsers = new Set<string>();
  for (const ctx of faker.helpers.arrayElements(activeCtx, 40)) {
    const u = pick(ctx.users).id;
    if (cartUsers.has(u)) continue;
    cartUsers.add(u);
    const cid = uuid();
    const updatedAt = new Date(now - faker.number.int({ min: 0, max: 12 }) * DAY);
    cartRows.push({ id: cid, userId: u, companyId: ctx.id, updatedAt });
    for (const v of faker.helpers.arrayElements(ctx.favorites, faker.number.int({ min: 1, max: 6 }))) {
      cartItemRows.push({
        cartId: cid,
        variantId: v.id,
        quantity: Math.max(v.min, v.per * faker.number.int({ min: 1, max: 3 })),
        addedAt: updatedAt,
      });
    }
  }
  // Demo-Einkäufer: gefüllter Warenkorb
  if (!cartUsers.has(named.demoBuyer!)) {
    const cid = uuid();
    cartRows.push({
      id: cid,
      userId: named.demoBuyer!,
      companyId: ctxs[0]!.id,
      updatedAt: new Date(now - 3600_000),
    });
    for (const v of ctxs[0]!.favorites.slice(0, 4))
      cartItemRows.push({ cartId: cid, variantId: v.id, quantity: Math.max(v.min, v.per * 2) });
  }
  await insertChunked(db, s.carts, cartRows);
  await insertChunked(db, s.cartItems, cartItemRows);

  // ------------------------------------------------------------ Benachrichtigungen, Audit, Integration
  const notifRows: (typeof s.notifications.$inferInsert)[] = [];
  const recentOrders = orderRows.filter((o) => o.companyId === ctxs[0]!.id).slice(0, 15);
  for (const uid of [named.demoBuyer!, named.demoApprover!, named.demoCustAdmin!, named.custBuyer!]) {
    for (const o of recentOrders.slice(0, 8)) {
      notifRows.push({
        userId: uid,
        type: o.status === 'pending_approval' ? 'approval.requested' : 'order.shipped',
        title:
          (o.status === 'pending_approval' ? 'Freigabe erforderlich: ' : 'Status aktualisiert: ') +
          o.orderNumber,
        body:
          o.status === 'pending_approval'
            ? 'Bestellwert über der Freigabegrenze'
            : 'Ihre Bestellung ist unterwegs.',
        link: '/portal/bestellungen/' + o.id,
        readAt: chance(0.6) ? new Date(now - DAY) : null,
        createdAt: o.createdAt as Date,
      });
    }
  }
  for (const uid of [named.demoInside!, named.demoAdmin!, named.inside!]) {
    for (const o of orderRows
      .filter((x) => x.status === 'submitted' || x.status === 'credit_hold')
      .slice(0, 10)) {
      notifRows.push({
        userId: uid,
        type: o.status === 'submitted' ? 'order.submitted' : 'order.credit_hold',
        title: (o.status === 'submitted' ? 'Neue Bestellung ' : 'Kreditprüfung: ') + o.orderNumber,
        body: (o.netCents! / 100).toLocaleString('de-DE', { style: 'currency', currency: 'EUR' }) + ' netto',
        link: '/intern/bestellungen/' + o.id,
        readAt: chance(0.5) ? new Date(now - DAY) : null,
        createdAt: o.createdAt as Date,
      });
    }
  }
  await insertChunked(db, s.notifications, notifRows);

  for (const ev of orderEvents.filter((e) => e.date.getTime() > now - 60 * DAY)) {
    auditRows.push({
      actorLabel: 'Kundenportal',
      companyId: ev.companyId,
      action: 'order.created',
      entityType: 'order',
      entityId: ev.orderId,
      details: {},
      ip: '93.184.216.0',
      createdAt: ev.date,
    });
  }
  for (let i = 0; i < 40; i++) {
    const c = pick(companyRows);
    auditRows.push({
      actorId: pick(staff.admin),
      actorLabel: 'Katrin Albers',
      companyId: c.id,
      action: pick(['customer.updated', 'price.customer_set', 'customer.reps_assigned', 'stock.updated']),
      entityType: 'company',
      entityId: c.id,
      details: {},
      createdAt: new Date(now - faker.number.int({ min: 0, max: 60 }) * DAY),
    });
  }
  await insertChunked(db, s.auditEvents, auditRows);

  const erpKey = process.env.ERP_MOCK_API_KEY;
  if (erpKey) {
    await db.insert(s.apiKeys).values({
      name: 'ERP-Simulation',
      prefix: erpKey.slice(0, 10),
      keyHash: sha256(erpKey),
      scopes: ['orders:read', 'orders:write', 'stock:write', 'prices:write'],
      createdById: named.admin,
    });
  }
  await db.insert(s.apiKeys).values({
    name: 'Altes Warenwirtschafts-Skript',
    prefix: 'bpk_x9Qa2',
    keyHash: sha256(randomToken()),
    scopes: ['stock:write'],
    createdById: named.admin,
    revokedAt: new Date(now - 40 * DAY),
    lastUsedAt: new Date(now - 45 * DAY),
  });
  const [wh] = await db
    .insert(s.webhookEndpoints)
    .values({
      url: env.ERP_MOCK_URL + '/webhooks',
      description: 'ERP-Simulation (Bestellereignisse)',
      events: ['order.created', 'order.confirmed', 'order.shipped', 'order.cancelled'],
      secret: process.env.ERP_WEBHOOK_SECRET || 'whsec_' + randomToken(24),
    })
    .returning();
  await insertChunked(
    db,
    s.webhookDeliveries,
    orderRows.slice(-30).map((o, i) => ({
      endpointId: wh!.id,
      event: 'order.created',
      payload: { event: 'order.created', data: { orderNumber: o.orderNumber } },
      status: (i % 11 === 5 ? 'failed' : 'success') as 'failed' | 'success',
      attempts: i % 11 === 5 ? 6 : 1,
      lastStatusCode: i % 11 === 5 ? 503 : 200,
      lastError: i % 11 === 5 ? 'HTTP 503' : null,
      deliveredAt: i % 11 === 5 ? null : (o.createdAt as Date),
      createdAt: o.createdAt as Date,
    })),
  );
  await db.insert(s.importJobs).values([
    {
      kind: 'stock',
      status: 'done',
      fileName: 'bestand_erp_' + isoDate(new Date(now - DAY)) + '.csv',
      source: 'erp',
      totalRows: 2140,
      processedRows: 2138,
      errorRows: 2,
      errors: [
        { row: 311, message: 'SKU unbekannt' },
        { row: 1987, message: 'Bestand ungültig' },
      ],
      createdById: named.admin,
      createdAt: new Date(now - DAY),
      finishedAt: new Date(now - DAY + 40_000),
    },
    {
      kind: 'prices',
      status: 'done',
      fileName: 'preise_2027_entwurf.csv',
      totalRows: 640,
      processedRows: 640,
      errorRows: 0,
      createdById: named.admin,
      createdAt: new Date(now - 12 * DAY),
      finishedAt: new Date(now - 12 * DAY + 20_000),
    },
    {
      kind: 'products',
      status: 'done',
      fileName: 'neuheiten_herbst.csv',
      totalRows: 48,
      processedRows: 46,
      errorRows: 2,
      errors: [
        { row: 7, message: 'Kategorie unbekannt' },
        { row: 31, message: 'Produktname fehlt' },
      ],
      createdById: named.admin,
      createdAt: new Date(now - 45 * DAY),
      finishedAt: new Date(now - 45 * DAY + 9000),
    },
  ]);

  // ------------------------------------------------------------ Abgeleitete Werte
  // Kreditausschöpfung = offene Auftragswerte (auf Rechnung) – bezahlte Rechnungen – Gutschriften
  await db.execute(sql`
    update credit_accounts ca set used_cents = greatest(0, coalesce((
      select sum(o.gross_cents) from orders o where o.company_id = ca.company_id and o.payment_method = 'invoice'
        and o.status in ('submitted','confirmed','partially_shipped','shipped','completed')), 0)
      - coalesce((select sum(i.gross_cents) from invoices i join orders o on o.id = i.order_id
        where i.company_id = ca.company_id and i.status = 'paid' and o.payment_method = 'invoice'), 0)
      - coalesce((select sum(c.gross_cents) from credit_notes c where c.company_id = ca.company_id), 0)
      - coalesce((select sum(o.gross_cents) - sum(coalesce(inv.g,0)) from orders o
          left join (select order_id, sum(gross_cents) g from invoices group by order_id) inv on inv.order_id = o.id
          where o.company_id = ca.company_id and o.status = 'completed' and o.payment_method = 'invoice' and false), 0))`);
  // Rahmen so setzen, dass die meisten Kunden Luft haben; Kantine Nordwerk knapp am Limit
  await db.execute(
    sql`update credit_accounts set limit_cents = greatest(limit_cents, (ceil((used_cents + 500000) / 500000.0) * 500000)::int) where company_id <> ${ctxs[2]!.id}`,
  );
  await db.execute(
    sql`update credit_accounts set limit_cents = (ceil((used_cents + 45000) / 100000.0) * 100000)::int where company_id = ${ctxs[2]!.id}`,
  );
  await db.execute(sql`
    update stock_levels s set reserved = coalesce((
      select sum(oi.quantity - oi.shipped_quantity) from order_items oi join orders o on o.id = oi.order_id
      where oi.variant_id = s.variant_id and o.status in ('pending_approval','credit_hold','awaiting_prepayment','submitted','confirmed','partially_shipped')), 0)`);
  // Kreditbuchungen (Auszug)
  await db.execute(sql`
    insert into credit_transactions (company_id, type, amount_cents, reference, created_at)
    select o.company_id, 'order', o.gross_cents, o.order_number, o.created_at from orders o
    where o.payment_method = 'invoice' and o.status in ('submitted','confirmed','partially_shipped','shipped','completed')
      and o.created_at > now() - interval '120 days'`);
  await db.execute(sql`
    insert into credit_transactions (company_id, type, amount_cents, reference, created_at)
    select i.company_id, 'payment', -i.gross_cents, i.invoice_number, i.paid_at from invoices i
    where i.status = 'paid' and i.paid_at > now() - interval '120 days'`);
  for (const [key, value] of seq) {
    await db
      .insert(s.numberSequences)
      .values({ key, value })
      .onConflictDoUpdate({ target: s.numberSequences.key, set: { value } });
  }
  await db.execute(
    sql`insert into number_sequences (key, value) values ('K-0', ${10000 + COMPANIES}) on conflict (key) do update set value = excluded.value`,
  );
  log('fertig');
  return { internalPassword, named };
}

/** Alle Tabellen leeren (Migrationstabelle bleibt) */
export async function truncateAll() {
  const res = await db.execute<{ tablename: string }>(
    sql`select tablename from pg_tables where schemaname = 'public'`,
  );
  const tables = res.rows.map((r) => '"' + r.tablename + '"').join(', ');
  if (tables) await db.execute(sql.raw('truncate table ' + tables + ' restart identity cascade'));
}

/** Nächtlicher Demo-Reset: Daten vollständig neu erzeugen */
export async function resetDemoData() {
  await truncateAll();
  await seed({ quiet: true });
}
