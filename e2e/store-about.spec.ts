import { expect, test, type Page } from "@playwright/test";
import { gotoStore } from "./helpers/store";

// The admin edits it in e2e/admin-nosotros.spec.ts (and restores the defaults); here: the default content.
const INTRO = "Somos una hamburguesería que ofrece un producto artesanal";
const TITLES = ["Las máquinas", "Los héroes", "Las admins"];

async function aboutInView(page: Page) {
  await gotoStore(page);
  const about = page.getByTestId("about-section");
  await about.scrollIntoViewIfNeeded();
  await expect(about).toBeVisible();
  return about;
}

test("the Nosotros section closes the menu, before the footer", async ({ page }) => {
  const about = await aboutInView(page);
  await expect(about.getByRole("heading", { name: "Nosotros", level: 2 })).toBeVisible();
  await expect(about).toContainText(INTRO);
  await expect(about.getByTestId("about-card").getByRole("heading", { level: 3 })).toHaveText(TITLES);

  const lastCategory = page.locator("main section[aria-labelledby]:not([data-testid=about-section])").last();
  const a = (await about.boundingBox())!;
  const c = (await lastCategory.boundingBox())!;
  const f = (await page.getByRole("contentinfo").boundingBox())!;
  expect(a.y).toBeGreaterThanOrEqual(c.y + c.height - 1);
  expect(a.y + a.height).toBeLessThanOrEqual(f.y + 1);
  await about.screenshot({ path: "test-results/shots/store-about-desktop.png", animations: "disabled" });
});

test("@mobile the Nosotros section stacks its cards and nothing overflows on a phone", async ({ page }) => {
  const about = await aboutInView(page);
  await expect(about.getByTestId("about-card")).toHaveCount(3);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  const [first, second] = await about.getByTestId("about-card").all();
  expect((await second.boundingBox())!.y).toBeGreaterThan((await first.boundingBox())!.y);
  await about.screenshot({ path: "test-results/shots/store-about-mobile.png", animations: "disabled" });
});
