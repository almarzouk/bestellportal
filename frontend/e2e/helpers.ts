import { expect, type Page } from "@playwright/test";

export const DEMO_PASSWORD = "Demo-Bestellportal-2026";
export const PASSWORD = process.env.E2E_PASSWORD ?? "";

export const USERS = {
  buyer: "einkauf@seeblick-hotel.example",
  approver: "freigabe@seeblick-hotel.example",
  lindeBuyer: "einkauf@gasthaus-linde.example",
  inside: "innendienst@nordgross.example",
  field: "aussendienst@nordgross.example",
  demoBuyer: "demo.einkauf@seeblick-hotel.example",
  demoInside: "demo.innendienst@nordgross.example",
  demoField: "demo.aussendienst@nordgross.example",
  demoAdmin: "demo.admin@nordgross.example",
} as const;

const passwordFor = (email: string) => (email.startsWith("demo.") ? DEMO_PASSWORD : PASSWORD);

/** Anmeldung über die Oberfläche */
export async function loginUi(page: Page, email: string, next?: string) {
  await page.goto(next ? `/login?weiter=${encodeURIComponent(next)}` : "/login");
  await page.getByLabel("E-Mail-Adresse").fill(email);
  await page.getByLabel("Passwort", { exact: true }).fill(passwordFor(email));
  await page.getByRole("button", { name: "Anmelden" }).click();
  await expect(page).not.toHaveURL(/\/login/);
}

/** Schnelle Anmeldung per API (Cookies landen im Browser-Kontext) */
export async function loginApi(page: Page, email: string) {
  const res = await page.request.post("/api/v1/auth/login", { data: { email, password: passwordFor(email) }, headers: { origin: origin() } });
  expect(res.status(), `Login ${email}`).toBe(200);
}

export async function logout(page: Page) {
  await page.context().clearCookies();
}

export function origin() {
  return new URL(process.env.BASE_URL ?? "http://localhost:3310").origin;
}
