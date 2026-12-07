import { expect, test } from "@playwright/test";
import { loginApi, loginUi, logout, origin, USERS } from "./helpers";

test.describe.configure({ mode: "serial" });

test("Einkauf bestellt, Freigabe falls nötig, Innendienst bestätigt", async ({ page }) => {
  // Leerer Warenkorb als Ausgangslage
  await loginUi(page, USERS.buyer, "/portal");
  await expect(page).toHaveURL(/\/portal$/);
  await page.request.delete("/api/v1/cart", { headers: { origin: origin() } });

  // Artikel aus dem Katalog in den Warenkorb
  await page.goto("/portal/katalog");
  await page.locator('a[href^="/portal/katalog/"]').first().click();
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await page.getByRole("button", { name: "In den Warenkorb" }).first().click();
  await expect(page.getByText("In den Warenkorb gelegt")).toBeVisible();

  // Kasse
  await page.goto("/portal/warenkorb");
  await page.getByRole("link", { name: /Zur Kasse/ }).click();
  await page.getByLabel("Ihre Bestellnummer / Referenz").fill("E2E-Test");
  await page.getByRole("checkbox").last().check();
  await page.getByRole("button", { name: /Zahlungspflichtig bestellen/ }).click();
  const heading = page.getByRole("heading", { name: /Vielen Dank|wartet auf Freigabe|Prüfung nötig/ });
  await expect(heading).toBeVisible();
  const orderNumber = (await page.getByText(/BP-\d{4}-\d{6}/).first().textContent())!.match(/BP-\d{4}-\d{6}/)![0];

  // Falls eine Freigaberegel greift: Freigabe durch eine zweite Person
  if ((await heading.textContent())!.includes("Freigabe")) {
    await logout(page);
    await loginApi(page, USERS.approver);
    await page.goto("/portal/freigaben");
    const card = page.locator("li", { hasText: orderNumber });
    await card.getByRole("button", { name: "Freigeben" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Freigeben" }).click();
    await expect(page.getByText(/freigegeben/i).first()).toBeVisible();
  }

  // Innendienst bestätigt den Auftrag
  await logout(page);
  await loginApi(page, USERS.inside);
  await page.goto(`/intern/bestellungen?q=${orderNumber}`);
  await page.getByRole("link", { name: orderNumber }).first().click();
  await expect(page.getByRole("heading", { name: new RegExp(orderNumber) })).toBeVisible();
  const confirm = page.getByRole("button", { name: "Auftrag bestätigen" });
  if (await confirm.isVisible()) {
    await confirm.click();
    await expect(page.getByText("Bestätigt").first()).toBeVisible();
  }
});
