import { expect, test } from "@playwright/test";
import { beeps, openDelivery, orderCard, parkPendingOrders, placeDeliveryOrder, stubAudio } from "./helpers/caja";
import { assignInDb, cleanBoard, dcard, ensureCadet, lane, openPedidos, pingOrders, placeApproved, placeReady, runCleanups, tag } from "./helpers/despacho";
import { seedAddon } from "./helpers/editar";
import { authFile } from "./helpers/users";

// Gestión Delivery: one workspace with tabs (En preparación, Listos / Despacho, En camino, Recientes).
test.use({ storageState: authFile("encargada") });
test.beforeEach(async () => {
  await parkPendingOrders();
  await cleanBoard();
});
test.afterEach(runCleanups);
test.afterAll(cleanBoard);

const tabUrl = (page: import("@playwright/test").Page) => new URL(page.url()).searchParams.get("tab");

test("tabs: accessible tablist, deep links, unknown tab falls back, arrows move, the URL follows and survives a live refresh", async ({ page }) => {
  await openDelivery(page);
  const list = page.getByRole("tablist");
  await expect(list).toBeVisible();
  await expect(page.getByRole("tab")).toHaveText([/En preparación/, /Listos \/ Despacho/, /En camino/, /Recientes/]);
  await expect(page.getByRole("tab", { name: /Por aprobar/ })).toHaveCount(0);
  await expect(page.getByRole("tab", { name: /En preparación/ })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("tabpanel")).toHaveAttribute("data-tab", "preparing");

  // Arrow keys move the selection (and wrap around).
  await page.getByRole("tab", { name: /En preparación/ }).focus();
  await page.keyboard.press("ArrowRight");
  await expect(page.getByRole("tab", { name: /Listos/ })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("tab", { name: /Listos/ })).toBeFocused();
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("ArrowLeft");
  await expect(page.getByRole("tab", { name: /Recientes/ })).toHaveAttribute("aria-selected", "true");

  // The URL follows the tab, even after a live refresh.
  await page.getByRole("tab", { name: /En camino/ }).click();
  await expect.poll(() => tabUrl(page)).toBe("enroute");
  const o = await placeApproved({ paymentMethod: "cash" });
  await pingOrders(o.id);
  await page.waitForTimeout(1500);
  expect(tabUrl(page)).toBe("enroute");
  await expect(page.getByRole("tab", { name: /En camino/ })).toHaveAttribute("aria-selected", "true");
  await page.reload();
  await expect(page.getByRole("tab", { name: /En camino/ })).toHaveAttribute("aria-selected", "true");

  // Deep links and garbage.
  await openDelivery(page, "ready");
  await expect(page.getByRole("tabpanel")).toHaveAttribute("data-tab", "ready");
  await page.goto("/delivery?tab=nonsense");
  await expect(page.getByRole("tabpanel")).toHaveAttribute("data-tab", "preparing");
  await page.goto("/delivery?tab=pickup"); // a lane of the other sector is not a tab here
  await expect(page.getByRole("tabpanel")).toHaveAttribute("data-tab", "preparing");
  await page.goto("/delivery?tab=pending"); // the retired tab (old bookmarks) lands on preparation
  await expect(page.getByRole("tabpanel")).toHaveAttribute("data-tab", "preparing");
});

test("each tab shows its own orders and the badges count them live", async ({ page }) => {
  const cadet = await ensureCadet(`Tabs ${tag()}`);
  await openDelivery(page);
  const pending = await placeDeliveryOrder({ paymentMethod: "cash" });
  await expect(page.getByTestId("tab-pending")).toHaveCount(0);

  const prep = await placeApproved({ paymentMethod: "cash" });
  const ready = await placeReady({ paymentMethod: "cash" });
  const route = await placeReady({ paymentMethod: "transfer" });
  await assignInDb([route.id], cadet.id);
  await expect(page.getByTestId("tab-preparing-count")).toHaveText("1");
  await expect(page.getByTestId("tab-ready-count")).toHaveText("1");
  await expect(page.getByTestId("tab-enroute-count")).toHaveText("1");

  await page.getByTestId("tab-preparing").click();
  await expect(dcard(page, prep.number)).toBeVisible();
  await expect(dcard(page, ready.number)).toHaveCount(0);
  await expect(orderCard(page, pending.number)).toHaveCount(0);
  await page.getByTestId("tab-ready").click();
  await expect(dcard(page, ready.number)).toBeVisible();
  await expect(dcard(page, prep.number)).toHaveCount(0);
  await page.getByTestId("tab-enroute").click();
  await expect(page.locator(`[data-testid="route-order"][data-order-number="${route.number}"]`)).toBeVisible();
  await expect(lane(page, "enroute")).toBeVisible();
});

test("a selection for the cadet survives switching tabs; the assign bar belongs to Listos / Despacho", async ({ page }) => {
  const cadet = await ensureCadet(`Sel ${tag()}`);
  const a = await placeReady({ paymentMethod: "cash" });
  const b = await placeReady({ paymentMethod: "transfer" });
  await openDelivery(page, "ready");
  await dcard(page, a.number).getByTestId("select-order").check();
  await dcard(page, b.number).getByTestId("select-order").check();
  await expect(page.getByTestId("assign-summary")).toContainText("2 pedidos");
  await page.getByTestId("cadet-select").selectOption(String(cadet.id));

  await page.getByTestId("tab-recent").click();
  await expect(page.getByTestId("assign-bar")).toHaveCount(0);
  await page.getByTestId("tab-ready").click();
  await expect(page.getByTestId("assign-summary")).toContainText("2 pedidos");
  await expect(dcard(page, a.number).getByTestId("select-order")).toBeChecked();
  await expect(page.getByTestId("cadet-select")).toHaveValue(String(cadet.id));
  await page.getByTestId("assign-button").click();
  await expect(page.getByTestId("toast")).toContainText("2 pedidos en camino");
});

test("the delivery manager's screen is logistics only: no approvals, no reprint, no printer, no badge, no alert", async ({ page }) => {
  await stubAudio(page);
  await page.addInitScript(() => {
    window.localStorage.setItem("caja:sound", "on");
    document.hasFocus = () => false;
  });
  const prep = await placeApproved({ paymentMethod: "cash" });
  await openDelivery(page);
  // Lands on En preparación: the approved order has Tanda, Listo and Cancelar pedido, but no content editing.
  await expect(page.getByTestId("tab-preparing")).toHaveAttribute("aria-selected", "true");
  const card = dcard(page, prep.number);
  await expect(card).toBeVisible();
  await expect(card.getByTestId("tanda-field")).toBeVisible();
  await expect(card.getByTestId("mark-ready")).toBeVisible();
  await expect(card.getByTestId("cancel-order")).toBeVisible();
  await expect(card.getByTestId("add-products")).toHaveCount(0);
  await expect(card.getByRole("button", { name: /Editar pedido/ })).toHaveCount(0);

  // Recientes: no reprint.
  await page.getByTestId("tab-recent").click();
  await expect(page.getByTestId("recent-section")).toBeVisible();
  await expect(page.getByRole("button", { name: /Reimprimir/ })).toHaveCount(0);

  // No printer indicator in the header.
  await expect(page.getByTestId("printer-indicator")).toHaveCount(0);

  // A pending web delivery order: no tab, no nav badge, no title change, no beep (the cashier approves).
  await page.getByTestId("tab-enroute").click();
  const before = await beeps(page);
  const o = await placeDeliveryOrder({ paymentMethod: "cash" });
  await page.waitForTimeout(1500); // negative check: a live badge/alert would have arrived by now
  await expect(page.getByTestId("tab-pending")).toHaveCount(0);
  await expect(page.getByRole("navigation", { name: "Secciones" }).getByTestId("nav-badge")).toHaveCount(0);
  await expect(page).toHaveTitle(/^(?!.*Nuevo pedido)/);
  expect(await beeps(page)).toBe(before);
  await expect(page.getByTestId("caja-announcer")).not.toHaveText(`Nuevo pedido #${o.number}`);
  await expect(orderCard(page, o.number)).toHaveCount(0);
});

test("an unpaid add-on is read-only for the delivery manager (the cashier confirms it) and her Listo warns it is cancelled", async ({ page, browser }) => {
  const o = await placeApproved({ paymentMethod: "transfer" });
  const addon = await seedAddon(o.id);
  expect(addon.status).toBe("pendiente_pago");

  await openDelivery(page);
  const card = dcard(page, o.number);
  await expect(card).toBeVisible();
  const note = card.getByTestId("addon-pending-readonly");
  await expect(note).toContainText(`Adicional ${addon.seq} · sin pagar`);
  await expect(note).toContainText("Lo confirma la caja");
  await expect(note).toContainText("si marcás Listo, se cancela");
  await expect(card.getByTestId("addon-verify")).toHaveCount(0);
  await expect(card.getByTestId("addon-confirm")).toHaveCount(0);
  await expect(card.getByTestId("addon-cancel")).toHaveCount(0);

  // The cashier at the counter still gets the controls for the same add-on.
  const ctx = await browser.newContext({ storageState: authFile("cajera") });
  try {
    const cpage = await ctx.newPage();
    await openPedidos(cpage);
    const ccard = dcard(cpage, o.number);
    await expect(ccard.getByTestId("addon-verify")).toBeVisible();
    await expect(ccard.getByTestId("addon-confirm")).toBeVisible();
    await expect(ccard.getByTestId("addon-pending-readonly")).toHaveCount(0);
  } finally {
    await ctx.close();
  }
});
