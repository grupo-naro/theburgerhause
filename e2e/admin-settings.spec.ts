import { expect, test } from "@playwright/test";
import { gotoCheckout } from "./helpers/checkout";
import { findProduct, setAcceptingOrders, settingValue } from "./helpers/db";
import { openSheet, seedCart } from "./helpers/store";
import { shot } from "./helpers/shots";
import { authFile } from "./helpers/users";

test.use({ storageState: authFile("admin") });

/** Leave the shared test database open for business whatever happens. */
test.afterEach(async ({ page }) => {
  await page.goto("/admin/ajustes");
  const resume = page.getByRole("button", { name: "Reanudar pedidos" });
  if (await resume.isVisible()) await resume.click();
});

test("saves store data, alias/CBU and the toggle, and they persist after reload; the envío is not a setting anymore", async ({ page }) => {
  await page.goto("/admin/ajustes");
  await expect(page.getByRole("heading", { name: "Ajustes", level: 1 })).toBeVisible();
  await shot(page, "admin-ajustes");

  await page.getByLabel("Nombre del local").fill("The Burger House 828 E2E");
  await page.getByLabel("Dirección").fill("Av. Siempreviva 742");
  await page.getByLabel("Teléfono").fill("+54 11 5555-1234");
  await page.getByLabel("WhatsApp").fill("5491155551234");
  await page.getByLabel("Horarios").fill("Lun a Dom de 20 a 00");
  await page.getByLabel("Instagram").fill("@theburgerhouse_828");
  await page.getByLabel("Alias").fill("burger.house.828");
  await page.getByLabel("CBU / CVU").fill("0000003100012345678901");
  await expect(page.getByLabel("Costo de envío ($)")).toHaveCount(0); // typed by the cashier, by zone
  await page.getByRole("button", { name: "Guardar ajustes" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Ajustes guardados" })).toBeVisible();

  expect(await settingValue("bank_cbu")).toBe("0000003100012345678901");

  await page.reload();
  await expect(page.getByLabel("Nombre del local")).toHaveValue("The Burger House 828 E2E");
  await expect(page.getByLabel("Alias")).toHaveValue("burger.house.828");
  await expect(page.getByLabel("CBU / CVU")).toHaveValue("0000003100012345678901");
  await expect(page.getByLabel("WhatsApp")).toHaveValue("5491155551234");
  await expect(page.getByLabel("Horarios")).toHaveValue("Lun a Dom de 20 a 00");
  await expect(page.getByLabel("Instagram")).toHaveValue("theburgerhouse_828");

  // The footer links the profile; clearing the field removes it.
  await page.goto("/");
  const ig = page.getByRole("contentinfo").getByRole("link", { name: "@theburgerhouse_828" });
  await expect(ig).toHaveAttribute("href", "https://instagram.com/theburgerhouse_828");
  await page.goto("/admin/ajustes");
  await page.getByLabel("Instagram").fill("");
  await page.getByRole("button", { name: "Guardar ajustes" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Ajustes guardados" })).toBeVisible();
  await page.goto("/");
  await expect(page.getByRole("contentinfo").getByText("Instagram")).toHaveCount(0);
});

test("the quick toggle pauses and resumes orders, and the form follows it", async ({ page }) => {
  await page.goto("/admin/ajustes");
  await expect(page.getByText("Recibiendo pedidos", { exact: true })).toBeVisible();
  await expect(page.getByLabel("Recibiendo pedidos online")).toBeChecked();

  await page.getByRole("button", { name: "Pausar pedidos" }).click();
  await expect(page.getByText("Pedidos pausados", { exact: true })).toBeVisible();
  await expect(page.getByLabel("Recibiendo pedidos online")).not.toBeChecked();
  expect(await settingValue("accepting_orders")).toBe(false);

  await page.reload();
  await expect(page.getByText("Pedidos pausados", { exact: true })).toBeVisible();
  await shot(page, "admin-ajustes-paused");

  await page.getByRole("button", { name: "Reanudar pedidos" }).click();
  await expect(page.getByText("Recibiendo pedidos", { exact: true })).toBeVisible();
  expect(await settingValue("accepting_orders")).toBe(true);
});

test("the message shown while orders are paused is edited in Ajustes and reaches every closed notice", async ({ page }) => {
  const MSG = "Hoy cerramos por inventario. ¡Volvemos mañana a las 20!";
  const DEFAULT = "Por el momento no estamos tomando pedidos.";
  const field = page.getByLabel("Mensaje cuando los pedidos están pausados");
  // Typing can race hydration (the selection is lost and a keystroke lands elsewhere): retry until the value sticks.
  const type = (value: string) =>
    expect(async () => {
      await field.fill(value);
      await expect(field).toHaveValue(value, { timeout: 500 });
    }).toPass();
  await page.goto("/admin/ajustes");
  await expect(field).toHaveValue(DEFAULT);
  try {
    await type(MSG);
    await page.getByRole("button", { name: "Guardar ajustes" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Ajustes guardados" })).toBeVisible();
    expect(await settingValue("closed_message")).toBe(MSG);
    await page.getByRole("button", { name: "Pausar pedidos" }).click();
    await expect(page.getByText("Pedidos pausados", { exact: true })).toBeVisible();

    const ranchita = await findProduct("Ranchita simple");
    await seedCart(page, [{ productId: ranchita.id }]);
    const banner = page.getByTestId("closed-banner");
    await expect(banner).toContainText(MSG);
    await expect(banner).not.toContainText(DEFAULT);

    const sheet = await openSheet(page, "Ranchita simple");
    await expect(sheet.getByTestId("sheet-message")).toHaveText(MSG);
    await sheet.getByRole("button", { name: "Cerrar" }).click();

    await page.goto("/carrito");
    await expect(page.getByTestId("cart-continue")).toBeDisabled();
    await expect(page.getByTestId("cart-view").getByText(MSG, { exact: true })).toBeVisible();
    await expect(page.getByTestId("closed-banner")).toContainText(MSG);

    await gotoCheckout(page);
    await expect(page.getByTestId("checkout-closed")).toContainText(MSG);
  } finally {
    await setAcceptingOrders(true);
    // Blank brings back the default (saved through the form so the cached store info is refreshed too).
    await page.goto("/admin/ajustes");
    await expect(page.getByLabel("Recibiendo pedidos online")).toBeChecked();
    await type("");
    await page.getByRole("button", { name: "Guardar ajustes" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Ajustes guardados" })).toBeVisible();
  }
  await page.reload();
  await expect(field).toHaveValue(DEFAULT);
});

test("invalid CBU and alias show inline errors and keep what was typed", async ({ page }) => {
  await page.goto("/admin/ajustes");
  await page.getByLabel("Alias").fill("alias invalido");
  await page.getByLabel("CBU / CVU").fill("123");
  await page.getByRole("button", { name: "Guardar ajustes" }).click();
  await expect(page.getByText("El CBU/CVU tiene 22 dígitos, sin espacios")).toBeVisible();
  await expect(page.getByText("Solo letras, números, punto, guion y guion bajo").first()).toBeVisible();
  await expect(page.getByLabel("CBU / CVU")).toHaveValue("123");
  await shot(page, "admin-ajustes-error");
});

test("@mobile settings page is usable on a phone", async ({ page }) => {
  await page.goto("/admin/ajustes");
  await expect(page.getByRole("heading", { name: "Ajustes", level: 1 })).toBeVisible();
  await shot(page, "admin-ajustes-mobile");
});
