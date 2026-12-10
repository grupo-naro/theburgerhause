import { expect, test, type Page } from "@playwright/test";
import { visibleCardTitles } from "./helpers/about";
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
  // Three cards fit on a desktop: all visible, nothing to slide.
  await expect.poll(() => visibleCardTitles(page)).toEqual(TITLES);
  await expect(about.getByRole("button", { name: "Tarjeta siguiente" })).toHaveCount(0);
  await about.screenshot({ path: "test-results/shots/store-about-desktop.png", animations: "disabled" });
});

test("@mobile on a phone the cards are a carousel: one at a time, arrows and dots, nothing overflows", async ({ page }) => {
  const about = await aboutInView(page);
  await expect(about.getByTestId("about-card")).toHaveCount(3);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  await expect.poll(() => visibleCardTitles(page)).toEqual([TITLES[0]]);
  await about.screenshot({ path: "test-results/shots/store-about-mobile.png", animations: "disabled" });

  await about.getByRole("button", { name: "Tarjeta siguiente" }).click();
  await expect.poll(() => visibleCardTitles(page)).toEqual([TITLES[1]]);
  await expect(about.getByRole("button", { name: "Ir a la tarjeta 2" })).toHaveAttribute("aria-current", "true");
  await about.getByRole("button", { name: "Tarjeta anterior" }).click();
  await expect.poll(() => visibleCardTitles(page)).toEqual([TITLES[0]]);
  await about.getByRole("button", { name: "Ir a la tarjeta 3" }).click();
  await expect.poll(() => visibleCardTitles(page)).toEqual([TITLES[2]]);
  // From the last one, "next" goes back to the first.
  await about.getByRole("button", { name: "Tarjeta siguiente" }).click();
  await expect.poll(() => visibleCardTitles(page)).toEqual([TITLES[0]]);
});

test("@mobile the carousel advances on its own every 5 seconds", async ({ page }) => {
  await page.clock.install();
  await gotoStore(page);
  await page.getByTestId("about-section").scrollIntoViewIfNeeded();
  await page.mouse.move(0, 0); // not hovering it (hover pauses it)
  await expect.poll(() => visibleCardTitles(page)).toEqual([TITLES[0]]);
  await page.clock.runFor(5_500);
  await expect.poll(() => visibleCardTitles(page)).toEqual([TITLES[1]]);
  await page.clock.runFor(5_000);
  await expect.poll(() => visibleCardTitles(page)).toEqual([TITLES[2]]);
});
