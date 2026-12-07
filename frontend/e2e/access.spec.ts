import { expect, test } from "@playwright/test";
import { loginApi, origin, USERS } from "./helpers";

test("ohne Anmeldung führt jeder geschützte Bereich zum Login", async ({ page }) => {
  for (const path of ["/portal", "/intern", "/aussendienst"]) {
    await page.goto(path);
    await expect(page).toHaveURL(/\/login\?weiter=/);
  }
});

test("Kundinnen und Kunden kommen nicht in interne Bereiche @mobile", async ({ page }) => {
  await loginApi(page, USERS.buyer);
  await page.goto("/intern");
  await expect(page).toHaveURL(/\/portal$/);
  await page.goto("/aussendienst");
  await expect(page).toHaveURL(/\/portal$/);
  const res = await page.request.get("/api/v1/customers");
  expect(res.status()).toBe(403);
});

test("Außendienst sieht keinen Innendienst und keine fremden Kunden", async ({ page }) => {
  await loginApi(page, USERS.field);
  await page.goto("/intern");
  await expect(page).toHaveURL(/\/aussendienst$/);
  const mine = (await (await page.request.get("/api/v1/customers", { params: { pageSize: 100 } })).json()) as { items: { id: string }[] };
  const all = await page.request.get("/api/v1/admin/audit");
  expect(all.status()).toBe(403);
  // Ein Kunde, der nicht zugeordnet ist, ist nicht abrufbar
  await loginApi(page, USERS.inside);
  const every = (await (await page.request.get("/api/v1/customers", { params: { pageSize: 100 } })).json()) as { items: { id: string }[] };
  const foreign = every.items.find((c) => !mine.items.some((m) => m.id === c.id))!;
  await loginApi(page, USERS.field);
  expect([403, 404]).toContain((await page.request.get(`/api/v1/customers/${foreign.id}`)).status());
  await page.goto(`/aussendienst/kunden/${foreign.id}`);
  await expect(page.getByText(/Nicht gefunden|Kein Zugriff/).first()).toBeVisible();
});

test("fremde Bestellungen sind für andere Firmen unsichtbar", async ({ page }) => {
  await loginApi(page, USERS.buyer);
  const list = (await (await page.request.get("/api/v1/orders", { params: { pageSize: 1 } })).json()) as { items: { id: string }[] };
  const orderId = list.items[0]!.id;
  await loginApi(page, USERS.lindeBuyer);
  expect((await page.request.get(`/api/v1/orders/${orderId}`)).status()).toBe(404);
  await page.goto(`/portal/bestellungen/${orderId}`);
  await expect(page.getByText(/nicht gefunden/i).first()).toBeVisible();
});

test("Vier-Augen-Prinzip: niemand gibt die eigene Bestellung frei", async ({ page }) => {
  const h = { origin: origin() };
  await loginApi(page, USERS.buyer);
  await page.request.delete("/api/v1/cart", { headers: h });
  // Warenkorb auf gut 3.000 € netto bringen, damit die Regel „ab 2.500 €“ greift
  const hits = (await (await page.request.get("/api/v1/catalog/variants", { params: { q: "Gastro", limit: 8 } })).json()) as { sku: string; quantityPerUnit: number | null }[];
  const hit = hits[0]!;
  const pack = hit.quantityPerUnit ?? 1;
  await page.request.post("/api/v1/cart/quick-add", { headers: h, data: { lines: [{ sku: hit.sku, quantity: pack }] } });
  const one = (await (await page.request.get("/api/v1/cart")).json()) as { netCents: number };
  const factor = Math.ceil(300_000 / Math.max(1, one.netCents));
  await page.request.delete("/api/v1/cart", { headers: h });
  const add = await page.request.post("/api/v1/cart/quick-add", { headers: h, data: { lines: [{ sku: hit.sku, quantity: pack * factor }] } });
  expect(add.ok(), await add.text()).toBeTruthy();

  const addresses = (await (await page.request.get("/api/v1/company/addresses")).json()) as { id: string; type: string }[];
  const order = await page.request.post("/api/v1/orders", {
    headers: { ...h, "idempotency-key": `e2e-${Date.now()}` },
    data: { shippingAddressId: addresses.find((a) => a.type === "shipping")!.id, billingAddressId: addresses.find((a) => a.type === "billing")!.id, acceptAgb: true },
  });
  expect(order.status(), await order.text()).toBe(201);
  const created = (await order.json()) as { id: string; status: string };
  expect(created.status).toBe("pending_approval");

  // Die bestellende Person kann nicht freigeben – weder per API noch in der Oberfläche
  await loginApi(page, USERS.approver);
  const pending = (await (await page.request.get("/api/v1/approval-requests", { params: { status: "pending" } })).json()) as { id: string; orderId: string }[];
  const ar = pending.find((a) => a.orderId === created.id)!;
  expect(ar).toBeTruthy();
  await loginApi(page, USERS.buyer);
  expect((await page.request.post(`/api/v1/approval-requests/${ar.id}/approve`, { headers: h, data: {} })).status()).toBe(403);
  await page.goto("/portal/freigaben");
  await expect(page.getByRole("button", { name: "Freigeben" })).toHaveCount(0);

  // Eine zweite berechtigte Person gibt frei
  await loginApi(page, USERS.approver);
  const ok = await page.request.post(`/api/v1/approval-requests/${ar.id}/approve`, { headers: h, data: { comment: "E2E" } });
  expect(ok.status(), await ok.text()).toBe(200);
});

test("Demo-Konten sind schreibgeschützt @mobile", async ({ page }) => {
  await loginApi(page, USERS.demoBuyer);
  await page.goto("/portal");
  await expect(page.getByText("Demo-Umgebung, keine echten Daten")).toBeVisible();
  const res = await page.request.post("/api/v1/cart/quick-add", { headers: { origin: origin() }, data: { lines: [{ sku: "NG-000", quantity: 1 }] } });
  expect(res.status()).toBe(403);
  expect(((await res.json()) as { type: string }).type).toContain("demo-read-only");
});
