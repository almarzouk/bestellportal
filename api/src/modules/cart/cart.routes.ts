import { and, asc, desc, eq, or, sql } from 'drizzle-orm';
import { Router } from 'express';
import { z } from 'zod';
import {
  cartItems,
  carts,
  companyUsers,
  orderTemplateItems,
  orderTemplates,
  productVariants,
  products,
  users,
} from '../../db/schema/index.js';
import { idParam, route } from '../../lib/http.js';
import { notFound, unprocessable } from '../../lib/problem.js';
import { assertCompanyAccess } from '../../services/access.service.js';
import {
  addToCart,
  cartView,
  getOrCreateCart,
  parseOrderCsv,
  variantIdBySku,
  type AddResult,
} from './cart.service.js';
import { outerId } from '../../db/sql.js';

export const cartRouter = Router();
const B = '/cart';
/** Kunden (alle Rollen) sowie Innen- und Außendienst für Bestellungen im Kundenauftrag */
const ORDERING = { kind: 'user' } as const;

const ensureOrderingRole = (roles: string[]) => {
  if (
    !roles.some((r) => ['buyer', 'approver', 'customer_admin', 'inside_sales', 'field_sales'].includes(r))
  ) {
    throw unprocessable('Diese Rolle kann nicht bestellen.', 'role-cannot-order');
  }
};

route(cartRouter, B, {
  method: 'get',
  path: '/',
  tag: 'cart',
  summary: 'Warenkorb mit aktuellen Preisen, VPE-Hinweisen und Summen',
  access: ORDERING,
  handler: async ({ db, user }) => {
    if (user.kind === 'staff') {
      const [c] = await db.select().from(carts).where(eq(carts.userId, user.userId));
      if (!c)
        return { id: null, items: [], netCents: 0, vatCents: 0, grossCents: 0, breakdown: [], itemCount: 0 };
      return cartView(db, c.id);
    }
    return cartView(db, (await getOrCreateCart(db, user)).id);
  },
});

route(cartRouter, B, {
  method: 'post',
  path: '/context',
  tag: 'cart',
  summary: 'Innen-/Außendienst: Kunden wählen, für den bestellt wird (leert den Warenkorb)',
  access: { kind: 'staff', roles: ['inside_sales', 'field_sales'] },
  body: z.object({ companyId: z.string().uuid(), onBehalfOfUserId: z.string().uuid() }),
  handler: async ({ db, user, body }) => {
    await assertCompanyAccess(db, user, body.companyId);
    const [cu] = await db
      .select()
      .from(companyUsers)
      .where(and(eq(companyUsers.userId, body.onBehalfOfUserId), eq(companyUsers.companyId, body.companyId)));
    if (!cu) throw unprocessable('Ansprechpartner gehört nicht zum Kunden.', 'invalid-contact');
    return db.transaction(async (tx) => {
      const [existing] = await tx.select().from(carts).where(eq(carts.userId, user.userId));
      if (existing) {
        if (existing.companyId !== body.companyId)
          await tx.delete(cartItems).where(eq(cartItems.cartId, existing.id));
        await tx
          .update(carts)
          .set({ companyId: body.companyId, onBehalfOfUserId: body.onBehalfOfUserId, updatedAt: new Date() })
          .where(eq(carts.id, existing.id));
        return cartView(tx, existing.id);
      }
      const [c] = await tx
        .insert(carts)
        .values({ userId: user.userId, companyId: body.companyId, onBehalfOfUserId: body.onBehalfOfUserId })
        .returning();
      return cartView(tx, c!.id);
    });
  },
});

route(cartRouter, B, {
  method: 'post',
  path: '/items',
  tag: 'cart',
  summary: 'Artikel hinzufügen (Menge wird auf VPE gerundet)',
  access: ORDERING,
  body: z.object({ variantId: z.string().uuid(), quantity: z.number().int().min(1).max(100_000) }),
  handler: async ({ db, user, body }) => {
    ensureOrderingRole(user.roles);
    const cart = await getOrCreateCart(db, user);
    const result = await addToCart(db, cart.id, body.variantId, body.quantity);
    if (result.status === 'not-found') throw notFound('Artikel');
    if (result.status === 'below-minimum' || result.status === 'invalid') {
      throw unprocessable(result.message, result.status);
    }
    return { result, cart: await cartView(db, cart.id) };
  },
});

route(cartRouter, B, {
  method: 'patch',
  path: '/items/:id',
  tag: 'cart',
  summary: 'Menge einer Position ändern',
  access: ORDERING,
  params: idParam,
  body: z.object({ quantity: z.number().int().min(1).max(100_000) }),
  handler: async ({ db, user, params, body }) => {
    const cart = await getOrCreateCart(db, user);
    const [item] = await db
      .select()
      .from(cartItems)
      .where(and(eq(cartItems.id, params.id), eq(cartItems.cartId, cart.id)));
    if (!item) throw notFound('Position');
    const result = await addToCart(db, cart.id, item.variantId, body.quantity, true);
    if (result.status === 'below-minimum' || result.status === 'invalid') {
      throw unprocessable(result.message, result.status);
    }
    return { result, cart: await cartView(db, cart.id) };
  },
});

route(cartRouter, B, {
  method: 'delete',
  path: '/items/:id',
  tag: 'cart',
  summary: 'Position entfernen',
  access: ORDERING,
  params: idParam,
  handler: async ({ db, user, params }) => {
    const cart = await getOrCreateCart(db, user);
    const r = await db
      .delete(cartItems)
      .where(and(eq(cartItems.id, params.id), eq(cartItems.cartId, cart.id)))
      .returning({ id: cartItems.id });
    if (r.length === 0) throw notFound('Position');
    return cartView(db, cart.id);
  },
});

route(cartRouter, B, {
  method: 'delete',
  path: '/',
  tag: 'cart',
  summary: 'Warenkorb leeren',
  access: ORDERING,
  handler: async ({ db, user }) => {
    const cart = await getOrCreateCart(db, user);
    await db.delete(cartItems).where(eq(cartItems.cartId, cart.id));
    return cartView(db, cart.id);
  },
});

const quickLine = z.object({
  sku: z.string().trim().min(1).max(60),
  quantity: z.number().int().min(1).max(100_000),
});

async function quickAdd(
  db: Parameters<typeof cartView>[0],
  cartId: string,
  lines: { sku: string; quantity: number; line?: number }[],
) {
  const map = await variantIdBySku(
    db,
    lines.map((l) => l.sku),
  );
  const results: (AddResult & { line?: number })[] = [];
  for (const l of lines) {
    const id = map.get(l.sku.toUpperCase());
    if (!id) {
      results.push({ sku: l.sku, status: 'not-found', message: 'Artikelnummer unbekannt.', line: l.line });
      continue;
    }
    if (l.quantity <= 0) {
      results.push({
        sku: l.sku,
        status: 'invalid',
        message: 'Menge fehlt oder ist ungültig.',
        line: l.line,
      });
      continue;
    }
    const r = await addToCart(db, cartId, id, l.quantity);
    results.push({ ...r, sku: r.sku || l.sku, line: l.line });
  }
  return {
    results,
    added: results.filter((r) => r.status === 'added' || r.status === 'rounded').length,
    failed: results.filter((r) => r.status !== 'added' && r.status !== 'rounded').length,
    cart: await cartView(db, cartId),
  };
}

route(cartRouter, B, {
  method: 'post',
  path: '/quick-add',
  tag: 'cart',
  summary: 'Schnellbestellung: mehrere Artikelnummern mit Menge',
  access: ORDERING,
  body: z.object({ lines: z.array(quickLine).min(1).max(100) }),
  handler: async ({ db, user, body }) => {
    ensureOrderingRole(user.roles);
    const cart = await getOrCreateCart(db, user);
    return quickAdd(db, cart.id, body.lines);
  },
});

route(cartRouter, B, {
  method: 'post',
  path: '/import-csv',
  tag: 'cart',
  summary: 'CSV-Upload (Artikelnummer;Menge) in den Warenkorb',
  access: ORDERING,
  body: z.object({ csv: z.string().min(1).max(200_000) }),
  handler: async ({ db, user, body }) => {
    ensureOrderingRole(user.roles);
    const lines = parseOrderCsv(body.csv);
    if (lines.length === 0) throw unprocessable('Die Datei enthält keine Positionen.', 'empty-csv');
    const cart = await getOrCreateCart(db, user);
    return quickAdd(db, cart.id, lines);
  },
});

// ---------------------------------------------------------------- Bestelllisten (Vorlagen)

export const templateRouter = Router();
const T = '/order-templates';
const CUSTOMER = { kind: 'customer' } as const;

const visibleTemplate = (companyId: string, userId: string) =>
  and(
    eq(orderTemplates.companyId, companyId),
    or(eq(orderTemplates.isShared, true), eq(orderTemplates.createdById, userId)),
  );

route(templateRouter, T, {
  method: 'get',
  path: '/',
  tag: 'order-templates',
  summary: 'Gespeicherte Bestelllisten',
  access: CUSTOMER,
  handler: async ({ db, user }) =>
    db
      .select({
        id: orderTemplates.id,
        name: orderTemplates.name,
        isShared: orderTemplates.isShared,
        createdAt: orderTemplates.createdAt,
        createdBy: sql<string>`${users.firstName} || ' ' || ${users.lastName}`,
        itemCount: sql<number>`(select count(*) from order_template_items i where i.template_id = ${outerId(orderTemplates)})`,
      })
      .from(orderTemplates)
      .innerJoin(users, eq(users.id, orderTemplates.createdById))
      .where(visibleTemplate(user.companyId!, user.userId))
      .orderBy(desc(orderTemplates.createdAt)),
});

route(templateRouter, T, {
  method: 'get',
  path: '/:id',
  tag: 'order-templates',
  summary: 'Bestellliste mit Positionen',
  access: CUSTOMER,
  params: idParam,
  handler: async ({ db, user, params }) => {
    const [t] = await db
      .select()
      .from(orderTemplates)
      .where(and(eq(orderTemplates.id, params.id), visibleTemplate(user.companyId!, user.userId)));
    if (!t) throw notFound('Bestellliste');
    const items = await db
      .select({
        id: orderTemplateItems.id,
        variantId: orderTemplateItems.variantId,
        quantity: orderTemplateItems.quantity,
        sku: productVariants.sku,
        name: sql<string>`${products.name} || ' – ' || ${productVariants.name}`,
        productSlug: products.slug,
      })
      .from(orderTemplateItems)
      .innerJoin(productVariants, eq(productVariants.id, orderTemplateItems.variantId))
      .innerJoin(products, eq(products.id, productVariants.productId))
      .where(eq(orderTemplateItems.templateId, t.id))
      .orderBy(asc(productVariants.sku));
    return { ...t, items };
  },
});

route(templateRouter, T, {
  method: 'post',
  path: '/',
  tag: 'order-templates',
  summary: 'Aktuellen Warenkorb als Bestellliste speichern',
  access: CUSTOMER,
  status: 201,
  body: z.object({ name: z.string().trim().min(1).max(80), isShared: z.boolean().default(true) }),
  handler: async ({ db, user, body }) => {
    const cart = await getOrCreateCart(db, user);
    const items = await db.select().from(cartItems).where(eq(cartItems.cartId, cart.id));
    if (items.length === 0) throw unprocessable('Der Warenkorb ist leer.', 'empty-cart');
    return db.transaction(async (tx) => {
      const [t] = await tx
        .insert(orderTemplates)
        .values({
          companyId: user.companyId!,
          createdById: user.userId,
          name: body.name,
          isShared: body.isShared,
        })
        .returning();
      await tx
        .insert(orderTemplateItems)
        .values(items.map((i) => ({ templateId: t!.id, variantId: i.variantId, quantity: i.quantity })));
      return t;
    });
  },
});

route(templateRouter, T, {
  method: 'patch',
  path: '/:id',
  tag: 'order-templates',
  summary: 'Bestellliste umbenennen oder Positionen ersetzen',
  access: CUSTOMER,
  params: idParam,
  body: z.object({
    name: z.string().trim().min(1).max(80).optional(),
    isShared: z.boolean().optional(),
    items: z
      .array(z.object({ variantId: z.string().uuid(), quantity: z.number().int().min(1).max(100_000) }))
      .max(300)
      .optional(),
  }),
  handler: async ({ db, user, params, body }) => {
    const [t] = await db
      .select()
      .from(orderTemplates)
      .where(
        and(
          eq(orderTemplates.id, params.id),
          eq(orderTemplates.companyId, user.companyId!),
          eq(orderTemplates.createdById, user.userId),
        ),
      );
    if (!t) throw notFound('Bestellliste');
    await db.transaction(async (tx) => {
      const { items, ...patch } = body;
      if (Object.keys(patch).length)
        await tx.update(orderTemplates).set(patch).where(eq(orderTemplates.id, t.id));
      if (items) {
        await tx.delete(orderTemplateItems).where(eq(orderTemplateItems.templateId, t.id));
        if (items.length)
          await tx.insert(orderTemplateItems).values(items.map((i) => ({ ...i, templateId: t.id })));
      }
    });
    return { ok: true };
  },
});

route(templateRouter, T, {
  method: 'delete',
  path: '/:id',
  tag: 'order-templates',
  summary: 'Bestellliste löschen',
  access: CUSTOMER,
  params: idParam,
  handler: async ({ db, user, params }) => {
    const r = await db
      .delete(orderTemplates)
      .where(
        and(
          eq(orderTemplates.id, params.id),
          eq(orderTemplates.companyId, user.companyId!),
          eq(orderTemplates.createdById, user.userId),
        ),
      )
      .returning({ id: orderTemplates.id });
    if (r.length === 0) throw notFound('Bestellliste');
    return undefined;
  },
});

route(templateRouter, T, {
  method: 'post',
  path: '/:id/to-cart',
  tag: 'order-templates',
  summary: 'Bestellliste in den Warenkorb übernehmen',
  access: CUSTOMER,
  params: idParam,
  handler: async ({ db, user, params }) => {
    const [t] = await db
      .select()
      .from(orderTemplates)
      .where(and(eq(orderTemplates.id, params.id), visibleTemplate(user.companyId!, user.userId)));
    if (!t) throw notFound('Bestellliste');
    const items = await db.select().from(orderTemplateItems).where(eq(orderTemplateItems.templateId, t.id));
    const cart = await getOrCreateCart(db, user);
    const results = [];
    for (const i of items) results.push(await addToCart(db, cart.id, i.variantId, i.quantity));
    return { results, cart: await cartView(db, cart.id) };
  },
});
