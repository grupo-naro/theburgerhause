import { expect, test, type Page } from "@playwright/test";
import { visibleCardTitles } from "./helpers/about";
import { shot } from "./helpers/shots";
import { authFile } from "./helpers/users";

test.use({ storageState: authFile("admin") });

const save = async (page: Page) => {
  await page.getByRole("button", { name: "Guardar" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Nosotros guardado" })).toBeVisible();
};
/** Opens the page and waits for hydration (the form is controlled: typing before it would be lost). */
async function open(page: Page) {
  await page.goto("/admin/nosotros");
  await expect(page.getByTestId("about-form")).toHaveAttribute("data-ready", "true");
}
const card = (page: Page, n: number) => page.getByRole("group", { name: `Tarjeta ${n}`, exact: true });

/** Leave the store with the original texts whatever happens. */
test.afterEach(async ({ page }) => {
  await open(page);
  await page.getByRole("button", { name: "Restaurar textos originales" }).click();
  await save(page);
});

test("the admin edits the title, adds, reorders and removes cards; the store follows", async ({ page }) => {
  await page.goto("/admin");
  await page.getByRole("navigation", { name: "Administración" }).getByRole("link", { name: "Nosotros" }).click();
  await expect(page.getByRole("heading", { name: "Nosotros", level: 1 })).toBeVisible();
  await expect(page.getByTestId("about-form")).toHaveAttribute("data-ready", "true");
  await expect(page.getByLabel("Título", { exact: true })).toHaveValue("Nosotros");
  await expect(page.getByRole("group", { name: /^Tarjeta \d$/ })).toHaveCount(3);
  await shot(page, "admin-nosotros");

  await page.getByLabel("Título", { exact: true }).fill("Quiénes somos");
  await page.getByRole("button", { name: "Agregar tarjeta" }).click();
  await card(page, 4).getByText("Estrella").click();
  await card(page, 4).getByLabel("Título de la tarjeta").fill("La casa");
  await card(page, 4).getByLabel("Texto de la tarjeta").fill("Desde 2019");
  await page.getByRole("button", { name: "Subir tarjeta 4" }).click();
  await page.getByRole("button", { name: "Subir tarjeta 3" }).click();
  await expect(card(page, 2).getByLabel("Título de la tarjeta")).toHaveValue("La casa");
  await page.getByRole("button", { name: "Quitar tarjeta 4" }).click(); // "Las admins"
  await save(page);

  await page.reload();
  await expect(page.getByLabel("Título", { exact: true })).toHaveValue("Quiénes somos");
  await expect(card(page, 2).getByLabel("Título de la tarjeta")).toHaveValue("La casa");
  await expect(card(page, 2).getByRole("radio", { name: "Estrella" })).toBeChecked();

  await page.goto("/");
  const about = page.getByTestId("about-section");
  await expect(about.getByRole("heading", { level: 2 })).toHaveText("Quiénes somos");
  await expect(about.getByTestId("about-card").getByRole("heading", { level: 3 })).toHaveText([
    "Las máquinas",
    "La casa",
    "Los héroes",
  ]);
});

test("with four cards a desktop shows three and the carousel slides to the fourth", async ({ page }) => {
  await open(page);
  await page.getByRole("button", { name: "Agregar tarjeta" }).click();
  await card(page, 4).getByLabel("Título de la tarjeta").fill("La casa");
  await save(page);

  await page.goto("/");
  await expect(page.getByTestId("cart-button")).toHaveAttribute("data-ready", "true");
  const about = page.getByTestId("about-section");
  await about.scrollIntoViewIfNeeded();
  await expect.poll(() => visibleCardTitles(page)).toEqual(["Las máquinas", "Los héroes", "Las admins"]);
  await about.getByRole("button", { name: "Tarjeta siguiente" }).click();
  await expect.poll(() => visibleCardTitles(page)).toEqual(["Los héroes", "Las admins", "La casa"]);
  await about.screenshot({ path: "test-results/shots/store-about-4-desktop.png", animations: "disabled" });
  await about.getByRole("button", { name: "Tarjeta siguiente" }).click(); // at the end: back to the start
  await expect.poll(() => visibleCardTitles(page)).toEqual(["Las máquinas", "Los héroes", "Las admins"]);
});

test("a blank card title shows its error and keeps what was typed", async ({ page }) => {
  await open(page);
  await page.getByLabel("Título", { exact: true }).fill("Otro título");
  await card(page, 1).getByLabel("Título de la tarjeta").fill("");
  await page.getByRole("button", { name: "Guardar" }).click();
  await expect(card(page, 1).getByText("Ingresá el título de la tarjeta")).toBeVisible();
  await expect(page.getByLabel("Título", { exact: true })).toHaveValue("Otro título");
  await expect(page.getByRole("group", { name: /^Tarjeta \d$/ })).toHaveCount(3);
});

test("switching it off hides the section in the store", async ({ page }) => {
  await open(page);
  await page.getByLabel("Mostrar la sección en la tienda").uncheck();
  await save(page);
  await page.goto("/");
  await expect(page.getByTestId("cart-button")).toHaveAttribute("data-ready", "true");
  await expect(page.getByTestId("about-section")).toHaveCount(0);
});

test("@mobile the Nosotros page is usable on a phone", async ({ page }) => {
  await open(page);
  await expect(page.getByRole("heading", { name: "Nosotros", level: 1 })).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  await shot(page, "admin-nosotros-mobile");
});
