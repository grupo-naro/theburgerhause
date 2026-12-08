import { expect, test } from "@playwright/test";
import { openDelivery, orderById, orderCard, placeCajaOrder } from "./helpers/caja";
import {
  assignInDb,
  cleanBoard,
  counterOrder,
  dcard,
  ensureCadet,
  lane,
  openDespacho,
  openPedidos,
  placeApproved,
  placeReady,
  tag,
  runCleanups,
} from "./helpers/despacho";
import { shot } from "./helpers/shots";
import { authFile } from "./helpers/users";

test.beforeEach(cleanBoard);
test.afterAll(cleanBoard);
test.afterEach(runCleanups);

test.describe("cajera", () => {
  test.use({ storageState: authFile("cajera") });

  test("Mostrador shows counter orders and delivery orders only while in preparation (no Listo, no dispatch), and controls the counter flow", async ({ page }) => {
    const cadet = await ensureCadet(`Ruta ${tag()}`);
    const delivery = await placeReady({ paymentMethod: "cash" });
    const prepDelivery = await placeApproved({ paymentMethod: "cash" });
    const onRoute = await placeReady({ paymentMethod: "cash" });
    await assignInDb([onRoute.id], cadet.id);
    const pos = await counterOrder();
    await openPedidos(page);

    await expect(page.getByRole("navigation", { name: "Secciones" }).getByRole("link", { name: "Mostrador" })).toHaveAttribute("aria-current", "page");
    await expect(dcard(page, pos.number)).toBeVisible();
    // A delivery order is on her board only while it is in preparation, tagged Delivery, with no Listo; once ready it
    // belongs to the delivery manager, and so do cadets, cash and the route.
    await expect(dcard(page, delivery.number)).toHaveCount(0);
    await expect(dcard(page, prepDelivery.number)).toBeVisible();
    await expect(dcard(page, prepDelivery.number)).toContainText("Delivery");
    await expect(dcard(page, prepDelivery.number).getByTestId("mark-ready")).toHaveCount(0);
    await expect(dcard(page, prepDelivery.number).getByTestId("select-order")).toHaveCount(0);
    await expect(dcard(page, prepDelivery.number).getByRole("button", { name: "Agregar productos" })).toBeVisible();
    await expect(dcard(page, prepDelivery.number).getByTestId("cancel-order")).toBeVisible();
    await expect(page.locator(`[data-testid="route-order"][data-order-number="${onRoute.number}"]`)).toHaveCount(0);
    await expect(page.getByTestId("lane-ready-delivery")).toHaveCount(0);
    await expect(page.getByTestId("lane-enroute")).toHaveCount(0);
    await expect(page.getByTestId("cash-pending")).toHaveCount(0);
    await expect(page.getByTestId("select-order")).toHaveCount(0);
    await expect(page.getByTestId("select-all")).toHaveCount(0);
    await expect(page.getByTestId("assign-bar")).toHaveCount(0);
    await expect(page.getByTestId("render-link")).toHaveCount(0);
    await shot(page, "mostrador-pedidos-cajera");

    // The counter flow works end to end.
    await dcard(page, pos.number).getByTestId("mark-ready").click();
    await dcard(page, pos.number).getByTestId("call-pickup").click();
    await dcard(page, pos.number).getByTestId("deliver").click();
    await expect(dcard(page, pos.number)).toHaveCount(0);
    expect((await orderById(pos.orderId)).status).toBe("entregado");
  });
});

test.describe("encargada", () => {
  test.use({ storageState: authFile("encargada") });

  test("the delivery manager's UI has no Aprobar / Editar / Agregar productos / Reimprimir", async ({ page }) => {
    const prep = await placeApproved({ fulfillment: "delivery", paymentMethod: "cash" });
    const pending = await placeCajaOrder({ fulfillment: "delivery", paymentMethod: "cash", single: true });
    await openDelivery(page);
    await expect(dcard(page, prep.number)).toBeVisible();
    await expect(page.getByTestId("approve")).toHaveCount(0);
    await expect(page.getByTestId("tab-pending")).toHaveCount(0);
    await expect(orderCard(page, pending.number)).toHaveCount(0);
    await expect(dcard(page, prep.number).getByTestId("mark-ready")).toBeVisible();
    await expect(dcard(page, prep.number).getByRole("button", { name: "Agregar productos" })).toHaveCount(0);
    await expect(dcard(page, prep.number).getByRole("button", { name: /Editar pedido/ })).toHaveCount(0);
    await expect(page.getByRole("button", { name: /Reimprimir/ })).toHaveCount(0);
  });

  test("Gestión Delivery: checkboxes and the assign bar on Listos, Rendir on En camino; no counter orders", async ({ page }) => {
    const cadet = await ensureCadet(`Ruta ${tag()}`);
    const a = await placeReady({ paymentMethod: "cash" });
    const b = await placeReady({ paymentMethod: "cash" });
    await assignInDb([b.id], cadet.id);
    const pos = await counterOrder();
    await openDelivery(page, "ready");
    await expect(page.getByTestId("select-order")).toHaveCount(1);
    await dcard(page, a.number).getByTestId("select-order").check();
    await expect(page.getByTestId("assign-bar")).toBeVisible();
    await page.getByTestId("tab-enroute").click();
    await expect(page.getByTestId("render-link")).toBeVisible();
    await expect(dcard(page, pos.number)).toHaveCount(0);
    await expect(lane(page, "pickup")).toHaveCount(0);
    await page.getByTestId("render-link").click();
    await expect(page).toHaveURL(new RegExp(`/delivery/rendicion\\?cadet=${cadet.id}$`));
    // Whatever Task 8.5 renders there, the link must not 404.
    await expect(page.getByRole("main")).toBeVisible();
    await expect(page.getByText("could not be found")).toHaveCount(0);
  });
});

test.describe("admin", () => {
  test.use({ storageState: authFile("admin") });

  test("the general board /despacho shows checkboxes, the assign bar and Rendir", async ({ page }) => {
    const cadet = await ensureCadet(`Ruta ${tag()}`);
    const a = await placeReady({ paymentMethod: "cash" });
    const b = await placeReady({ paymentMethod: "cash" });
    await assignInDb([b.id], cadet.id);
    await openDespacho(page);
    await expect(page.getByTestId("select-order")).toHaveCount(1);
    await dcard(page, a.number).getByTestId("select-order").check();
    await expect(page.getByTestId("assign-bar")).toBeVisible();
    await expect(page.getByTestId("render-link")).toBeVisible();
    await page.getByTestId("render-link").click();
    await expect(page).toHaveURL(new RegExp(`/delivery/rendicion\\?cadet=${cadet.id}$`));
    await expect(page.getByRole("main")).toBeVisible();
    await expect(page.getByText("could not be found")).toHaveCount(0);
  });
});

test.describe("anonymous", () => {
  test.use({ storageState: { cookies: [], origins: [] } });
  test("is sent to /login", async ({ page }) => {
    await page.goto("/despacho");
    await expect(page).toHaveURL(/\/login/);
  });
});
