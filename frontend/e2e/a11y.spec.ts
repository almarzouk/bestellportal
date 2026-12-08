import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { loginApi, USERS } from "./helpers";

const pages: { user?: string; paths: string[] }[] = [
  { paths: ["/", "/login", "/registrieren", "/impressum"] },
  { user: USERS.demoBuyer, paths: ["/portal", "/portal/katalog", "/portal/warenkorb", "/portal/bestellungen", "/portal/rechnungen", "/portal/angebote"] },
  { user: USERS.demoInside, paths: ["/intern", "/intern/bestellungen", "/intern/kunden", "/intern/versand", "/intern/berichte"] },
  { user: USERS.demoField, paths: ["/aussendienst", "/aussendienst/kunden", "/aussendienst/besuche"] },
];

for (const group of pages) {
  for (const path of group.paths) {
    test(`Barrierefreiheit ${path} @mobile`, async ({ page }) => {
      if (group.user) await loginApi(page, group.user);
      await page.goto(path);
      await page.waitForLoadState("networkidle");
      await expect(page.locator("main, [role=main]").first()).toBeVisible();
      const result = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa"]).exclude("nextjs-portal").analyze();
      const serious = result.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
      expect(serious.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).slice(0, 3).join(", ")}`)).toEqual([]);
    });
  }
}
