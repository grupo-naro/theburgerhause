import type { Locator, Page } from "@playwright/test";

export const aboutCards = (page: Page): Locator => page.getByTestId("about-section").getByTestId("about-card");

/** Titles of the cards fully visible inside the carousel track (cards scrolled out are clipped by it). */
export async function visibleCardTitles(page: Page): Promise<string[]> {
  const track = (await page.getByTestId("about-track").boundingBox())!;
  const out: string[] = [];
  for (const card of await aboutCards(page).all()) {
    const b = (await card.boundingBox())!;
    if (b.x >= track.x - 1 && b.x + b.width <= track.x + track.width + 1) {
      out.push((await card.getByRole("heading", { level: 3 }).textContent()) ?? "");
    }
  }
  return out;
}
