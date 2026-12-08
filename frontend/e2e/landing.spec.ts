import { expect, test } from "@playwright/test";

test("Startseite stellt das Portal vor und verlinkt die Anmeldung @mobile", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Gastronomie-Großhandel online");
  await expect(page.getByRole("link", { name: "Impressum" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Datenschutz" })).toBeVisible();
  await page.getByRole("main").getByRole("link", { name: "Anmelden", exact: true }).click();
  await expect(page).toHaveURL(/\/login$/);
});

test("Demo-Rolle meldet von der Startseite mit einem Klick an", async ({ page }) => {
  await page.goto("/");
  await page.locator("#demo").getByRole("button", { name: /Einkäufer/ }).first().click();
  await expect(page).toHaveURL(/\/portal$/);
  await page.goto("/");
  await expect(page.getByRole("main").getByRole("link", { name: "Zu meinem Bereich" })).toHaveAttribute("href", "/portal");
});
