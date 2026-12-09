import { createHash } from "node:crypto";
import { expect, test, type BrowserContext, type Locator } from "@playwright/test";
import { eq } from "drizzle-orm";
import * as s from "../src/db/schema";
import { noHorizontalOverflow } from "./helpers/checkout";
import { audioContexts, beeps, countEventSources, openDelivery, openRetiro, orderById, orderCard, parkPendingOrders, placeDeliveryOrder, placeRetiroOrder, printJobsOf, stubAudio, typeDeliveryFee } from "./helpers/caja";
import { db, findStation } from "./helpers/db";
import { cleanBoard, dcard, lane, openPedidos, placeApproved, populateBoard, runCleanups, tag } from "./helpers/despacho";
import { staffContext } from "./helpers/journey";
import { deliveredFor, ensureCadet, openList, retireCadets } from "./helpers/rendicion";
import { shot, waitForStablePage } from "./helpers/shots";
import { authFile } from "./helpers/users";

// One workspace per sector, work split BY TASK: the cashier (Mostrador) approves every web order, delivery included, and
// owns its content; the Delivery station (encargada) only handles logistics (tanda, cadet, route); admin sees all.
test.use({ storageState: authFile("cajera") });
test.beforeEach(async () => {
  await parkPendingOrders();
  await cleanBoard();
});
test.afterEach(runCleanups);
test.afterAll(cleanBoard);

const SIZES = [
  { name: "1280", width: 1280, height: 900 },
  { name: "1024", width: 1024, height: 800 },
  { name: "768", width: 768, height: 1024 },
] as const;

/** The DB id of a context's session (the sha256 of its cookie token). */
async function sessionIdOf(ctx: BrowserContext): Promise<string> {
  const token = (await ctx.cookies()).find((c) => c.name === "bh_session")!.value;
  return createHash("sha256").update(token).digest("hex");
}

async function expectTarget(locator: Locator, what: string) {
  const box = await locator.first().boundingBox();
  expect(box, what).not.toBeNull();
  expect(box!.height, `${what} height`).toBeGreaterThanOrEqual(47.5);
}

test.describe("distribution by order type", () => {
  test("every pending web order is on the Mostrador PC (delivery included); the Delivery PC lists none; admin sees both", async ({ browser, baseURL }) => {
    const mostrador = await (await staffContext(browser, baseURL, "cajera")).newPage();
    const delivery = await (await staffContext(browser, baseURL, "encargada")).newPage();
    const adminCtx = await staffContext(browser, baseURL, "admin");
    const admin = await adminCtx.newPage();
    const adminSession = await sessionIdOf(adminCtx);
    try {
      await openRetiro(mostrador);
      await openDelivery(delivery);
      const d = await placeDeliveryOrder({ paymentMethod: "cash" });
      const t = await placeRetiroOrder({ paymentMethod: "cash" });

      // Live, no reload: both orders reach the Mostrador PC; the Delivery PC gets no approval work.
      await expect(orderCard(mostrador, d.number)).toBeVisible();
      await expect(orderCard(mostrador, t.number)).toBeVisible();
      await expect(orderCard(delivery, d.number)).toHaveCount(0);
      await expect(orderCard(delivery, t.number)).toHaveCount(0);
      await expect(mostrador.getByTestId("pending-count")).toHaveText("2");

      // A reload (server render) says the same: the rule is in the queries, not only in the live refresh.
      await mostrador.reload();
      await delivery.reload();
      await expect(orderCard(mostrador, d.number)).toBeVisible();
      await expect(orderCard(mostrador, t.number)).toBeVisible();
      await expect(orderCard(delivery, d.number)).toHaveCount(0);
      await expect(orderCard(delivery, t.number)).toHaveCount(0);

      // Admin's general view lists both (approving needs a station, so the admin sits at one meanwhile).
      await db().update(s.sessions).set({ stationId: (await findStation("Mostrador 1")).id }).where(eq(s.sessions.id, adminSession));
      await admin.goto("/caja");
      await expect(orderCard(admin, d.number)).toBeVisible();
      await expect(orderCard(admin, t.number)).toBeVisible();
    } finally {
      await mostrador.context().close();
      await delivery.context().close();
      await db().update(s.sessions).set({ stationId: null }).where(eq(s.sessions.id, adminSession));
      await admin.context().close();
    }
  });

  test("the cashier approves delivery and takeaway orders at Mostrador 1: both print there, delivery with its dispatch ticket", async ({ browser, baseURL }) => {
    const mostrador = await (await staffContext(browser, baseURL, "cajera")).newPage();
    try {
      const d = await placeDeliveryOrder({ paymentMethod: "cash" });
      const t = await placeRetiroOrder({ paymentMethod: "cash" });
      await openRetiro(mostrador);

      await typeDeliveryFee(orderCard(mostrador, d.number));
      await orderCard(mostrador, d.number).getByTestId("approve").click();
      await expect(orderCard(mostrador, d.number)).toHaveCount(0);
      await typeDeliveryFee(orderCard(mostrador, t.number));
      await orderCard(mostrador, t.number).getByTestId("approve").click();
      await expect(orderCard(mostrador, t.number)).toHaveCount(0);

      const mostradorStation = await findStation("Mostrador 1");
      const dJobs = await printJobsOf(d.id);
      const tJobs = await printJobsOf(t.id);
      expect(dJobs.map((j) => j.type)).toEqual(["customer", "delivery"]); // customer ticket (goes through the kitchen) + dispatch ticket
      expect(tJobs.map((j) => j.type)).toEqual(["customer"]);
      expect(dJobs.every((j) => j.stationId === mostradorStation.id)).toBe(true);
      expect(tJobs.every((j) => j.stationId === mostradorStation.id)).toBe(true);
      expect((await orderById(d.id)).stationId).toBe(mostradorStation.id);
      expect((await orderById(t.id)).stationId).toBe(mostradorStation.id);
    } finally {
      await mostrador.context().close();
    }
  });

  test("the counter sector also owns counter sales: POS orders are on Mostrador and in the Retiro recents, never on Delivery; delivery orders in the kitchen are on both", async ({ browser, baseURL }) => {
    const data = await populateBoard(tag());
    const mostrador = await (await staffContext(browser, baseURL, "cajera")).newPage();
    const delivery = await (await staffContext(browser, baseURL, "encargada")).newPage();
    try {
      // Mostrador: the counter sales (POS) in every counter lane, plus the delivery orders in the kitchen (no ready ones).
      await openPedidos(mostrador);
      for (const n of [data.prep[0], data.prep[1], data.readyCounter[1], data.pickup[1]]) await expect(dcard(mostrador, n)).toBeVisible();
      for (const n of data.readyDelivery.map((o) => o.number)) await expect(dcard(mostrador, n)).toHaveCount(0);
      await expect(lane(mostrador, "ready-delivery")).toHaveCount(0);
      await expect(lane(mostrador, "enroute")).toHaveCount(0);

      // Mostrador (unified): the web takeaway orders show up here too; delivery only while in the kitchen.
      await openRetiro(mostrador);
      for (const n of [data.prep[0], data.readyCounter[0], data.pickup[0]]) await expect(dcard(mostrador, n)).toBeVisible();
      for (const n of data.readyDelivery.map((o) => o.number)) await expect(dcard(mostrador, n)).toHaveCount(0);

      // Delivery: only delivery orders, and no counter lanes at all.
      await openDelivery(delivery, "preparing");
      await expect(dcard(delivery, data.prep[0])).toBeVisible();
      await expect(dcard(delivery, data.prep[1])).toHaveCount(0);
      await delivery.getByTestId("tab-ready").click();
      for (const o of data.readyDelivery) await expect(dcard(delivery, o.number)).toBeVisible();
      for (const n of data.readyCounter) await expect(dcard(delivery, n)).toHaveCount(0);
      await expect(lane(delivery, "pickup")).toHaveCount(0);
      await expect(lane(delivery, "ready-counter")).toHaveCount(0);
    } finally {
      await mostrador.context().close();
      await delivery.context().close();
      await retireCadets([data.cadet.id]);
    }
  });
});

test.describe("old URLs, guards and stations", () => {
  test("old URLs lead each role to its workspace; admin keeps the general views; ?cadet= links survive", async ({ browser, baseURL }) => {
    const cashier = await (await staffContext(browser, baseURL, "cajera")).newPage();
    const manager = await (await staffContext(browser, baseURL, "encargada")).newPage();
    const admin = await (await staffContext(browser, baseURL, "admin")).newPage();
    const cadet = await ensureCadet(`Link ${tag()}`);
    try {
      await cashier.goto("/caja");
      await expect(cashier).toHaveURL(/\/mostrador\/pedidos$/);
      await cashier.goto("/despacho");
      await expect(cashier).toHaveURL(/\/mostrador\/pedidos$/);
      await cashier.goto("/delivery");
      await expect(cashier).toHaveURL(/\/mostrador$/); // wrong role -> her home
      await cashier.goto("/delivery/rendicion");
      await expect(cashier).toHaveURL(/\/mostrador$/);

      for (const old of ["/caja", "/despacho", "/retiro", "/mostrador/pedidos", "/mostrador"]) {
        await manager.goto(old);
        await expect(manager, old).toHaveURL(/\/delivery$/);
      }
      await manager.goto(`/despacho/rendicion?cadet=${cadet.id}`);
      await expect(manager).toHaveURL(new RegExp(`/delivery/rendicion\\?cadet=${cadet.id}$`));
      await expect(manager.getByTestId("cadet-detail")).toBeVisible();
      await manager.goto("/despacho/rendicion");
      await expect(manager).toHaveURL(/\/delivery\/rendicion$/);

      await admin.goto("/caja");
      await expect(admin).toHaveURL(/\/caja$/);
      await admin.goto("/despacho");
      await expect(admin).toHaveURL(/\/despacho$/);
      await admin.goto("/despacho/rendicion");
      await expect(admin).toHaveURL(/\/delivery\/rendicion$/);
      for (const path of ["/mostrador/pedidos", "/delivery"]) {
        await admin.goto(path);
        await expect(admin, path).toHaveURL(new RegExp(`${path}$`));
        await expect(admin.getByRole("status").filter({ hasText: "En vivo" })).toBeVisible();
      }
    } finally {
      await cashier.context().close();
      await manager.context().close();
      await admin.context().close();
      await retireCadets([cadet.id]);
    }
  });

  test("the station picker only offers stations of the role's kind", async ({ browser, baseURL }) => {
    for (const [who, shown, hidden] of [
      ["cajera", /Mostrador 1/, /Delivery 1/],
      ["encargada", /Delivery 1/, /Mostrador 1/],
    ] as const) {
      const page = await (await staffContext(browser, baseURL, who)).newPage();
      try {
        await page.goto("/estacion");
        await expect(page.getByRole("button", { name: shown })).toBeVisible();
        await expect(page.getByRole("button", { name: hidden })).toHaveCount(0);
      } finally {
        await page.context().close();
      }
    }
    const admin = await (await staffContext(browser, baseURL, "admin")).newPage();
    try {
      await admin.goto("/estacion");
      await expect(admin.getByRole("button", { name: /Mostrador 1/ })).toBeVisible();
      await expect(admin.getByRole("button", { name: /Delivery 1/ })).toBeVisible();
    } finally {
      await admin.context().close();
    }
  });

  test("a cashier whose session sits at a Delivery station (unsupported combination) is sent to pick another one, with the reason", async ({ browser, baseURL }) => {
    const ctx = await staffContext(browser, baseURL, "cajera");
    const page = await ctx.newPage();
    const delivery = await findStation("Delivery 1");
    const mostrador = await findStation("Mostrador 1");
    const sessionId = await sessionIdOf(ctx);
    try {
      await db().update(s.sessions).set({ stationId: delivery.id }).where(eq(s.sessions.id, sessionId));
      await page.goto("/mostrador/pedidos");
      await expect(page).toHaveURL(/\/estacion\?next=%2Fmostrador%2Fpedidos&motivo=sector$/);
      await expect(page.getByTestId("wrong-station")).toContainText("otro sector");
      await expect(page.getByRole("button", { name: /Delivery 1/ })).toHaveCount(0);
      await page.getByRole("button", { name: /Mostrador 1/ }).click();
      await expect(page).toHaveURL(/\/mostrador\/pedidos$/);
    } finally {
      await db().update(s.sessions).set({ stationId: mostrador.id }).where(eq(s.sessions.id, sessionId));
      await ctx.close();
    }
  });

  test("every workspace page opens exactly one /api/events connection", async ({ browser, baseURL }) => {
    for (const [who, paths] of [
      ["cajera", ["/mostrador/pedidos", "/mostrador"]],
      ["encargada", ["/delivery", "/delivery?tab=enroute", "/delivery/rendicion"]],
    ] as const) {
      const ctx = await staffContext(browser, baseURL, who);
      try {
        for (const path of paths) {
          const page = await ctx.newPage();
          const streams = countEventSources(ctx);
          await page.goto(path);
          await expect(page.getByRole("status").filter({ hasText: "En vivo" })).toBeVisible();
          await page.waitForTimeout(500); // negative check: a second stream would have connected by now
          expect(streams.count(), path).toBe(1);
          await page.close();
        }
      } finally {
        await ctx.close();
      }
    }
  });
});

test.describe("layout of each workspace", () => {
  test("Mostrador PC: unified Mostrador and Venta at 1280 / 1024 / 768 — no overflow, big targets, screenshots", async ({ browser, baseURL }) => {
    const data = await populateBoard(tag());
    await placeApproved({ fulfillment: "takeaway", paymentMethod: "cash" }); // a web takeaway order in the kitchen
    await placeRetiroOrder({ paymentMethod: "cash", unitNote: "Sin sal" });
    await placeRetiroOrder({ paymentMethod: "transfer" });
    const ctx = await staffContext(browser, baseURL, "cajera");
    const page = await ctx.newPage();
    try {
      for (const size of SIZES) {
        await page.setViewportSize({ width: size.width, height: size.height });

        await openRetiro(page);
        expect(await noHorizontalOverflow(page), `retiro overflow at ${size.name}`).toBe(true);
        await expect(page.getByTestId("pending-count")).toHaveText("2");
        await expect(page.getByTestId("lane-preparing")).toBeVisible();
        await expect(page.getByTestId("lane-pickup")).toBeVisible();
        await expect(page.getByTestId("lane-ready-delivery")).toHaveCount(0);
        await expect(page.getByTestId("lane-enroute")).toHaveCount(0);
        const nav = page.getByRole("navigation", { name: "Secciones" });
        await expect(nav.getByRole("link")).toHaveText(["Venta", "Mostrador", "Pantalla"]);
        for (const link of await nav.getByRole("link").all()) await expectTarget(link, "nav link");
        await expectTarget(page.getByTestId("approve"), "Aprobar");
        await expectTarget(page.getByTestId("reject"), "Rechazar");
        await expectTarget(page.getByTestId("mark-ready"), "Listo");
        await expectTarget(page.getByTestId("call-pickup"), "Llamar");
        await expectTarget(lane(page, "pickup").getByTestId("deliver"), "Entregado");
        await shot(page, `sector-retiro-${size.name}`);

        await openPedidos(page);
        expect(await noHorizontalOverflow(page), `mostrador overflow at ${size.name}`).toBe(true);
        await expect(page.getByTestId("counter-preparing")).toBeVisible();
        await expect(page.getByTestId("counter-enRoute")).toHaveCount(0);
        for (const n of [data.prep[1], ...data.pickup.slice(1)]) await expect(dcard(page, n)).toBeVisible();
        await expectTarget(page.getByTestId("mark-ready"), "Listo");
        await shot(page, `sector-mostrador-${size.name}`);
      }
    } finally {
      await ctx.close();
      await retireCadets([data.cadet.id]);
    }
  });

  test("Delivery PC: Gestión Delivery (every tab) and Rendición at 1280 / 1024 / 768 — no overflow, big targets, screenshots", async ({ browser, baseURL }) => {
    const data = await populateBoard(tag());
    await placeDeliveryOrder({ paymentMethod: "cash", unitNote: "Sin sal" });
    await placeDeliveryOrder({ paymentMethod: "transfer", address: "San Martín 450, 2A" });
    const owing = await deliveredFor(data.cadet.id);
    const ctx = await staffContext(browser, baseURL, "encargada");
    const page = await ctx.newPage();
    try {
      for (const size of SIZES) {
        await page.setViewportSize({ width: size.width, height: size.height });
        await openDelivery(page);
        await waitForStablePage(page); // measure the settled document, never one that is still navigating
        const nav = page.getByRole("navigation", { name: "Secciones" });
        await expect(nav.getByRole("link")).toHaveText(["Gestión Delivery", "Rendición", "Pantalla"]);
        for (const link of await nav.getByRole("link").all()) await expectTarget(link, "nav link");
        for (const tab of await page.getByRole("tab").all()) await expectTarget(tab, "tab");

        for (const [tab, label] of [
          ["preparing", "En preparación"],
          ["ready", "Listos / Despacho"],
          ["enroute", "En camino"],
          ["recent", "Recientes"],
        ] as const) {
          await page.getByRole("tab", { name: new RegExp(label) }).click();
          await expect(page.getByRole("tab", { name: new RegExp(label) })).toHaveAttribute("aria-selected", "true");
          expect(new URL(page.url()).searchParams.get("tab")).toBe(tab);
          expect(await noHorizontalOverflow(page), `${tab} overflow at ${size.name}`).toBe(true);
          if (tab === "preparing") await expectTarget(page.getByTestId("mark-ready"), "Listo");
          if (tab === "ready") await expectTarget(page.getByTestId("select-order"), "checkbox");
          if (tab === "enroute") {
            await expectTarget(lane(page, "enroute").getByTestId("deliver"), "Entregado");
            await expectTarget(page.getByTestId("render-link"), "Rendir");
          }
          await shot(page, `sector-delivery-${tab}-${size.name}`);
        }
        // Delivery has no counter/pickup lanes at all.
        await expect(page.getByTestId("lane-pickup")).toHaveCount(0);
        await expect(page.getByTestId("lane-ready-counter")).toHaveCount(0);

        await openList(page);
        await waitForStablePage(page);
        expect(await noHorizontalOverflow(page), `rendicion overflow at ${size.name}`).toBe(true);
        await shot(page, `sector-rendicion-${size.name}`);
      }
      expect(owing.id).toBeGreaterThan(0);
    } finally {
      await ctx.close();
      await retireCadets([data.cadet.id]);
    }
  });
});

test.describe("new web orders outside the workspace page", () => {
  test("cashier on Venta: the Mostrador badge, banner, announcement and beep arrive live; on Mostrador there is exactly one alert", async ({ page }) => {
    await stubAudio(page);
    await page.addInitScript(() => {
      window.localStorage.setItem("caja:sound", "on");
      document.hasFocus = () => false;
    });
    await page.goto("/mostrador");
    await expect(page.getByRole("status").filter({ hasText: "En vivo" })).toBeVisible();
    await page.mouse.click(5, 5); // a gesture unlocks the audio
    await expect.poll(() => audioContexts(page)).toBe(1);
    await expect(page.getByTestId("sound-toggle")).toHaveAttribute("aria-pressed", "true"); // same stored preference as Mostrador
    // By href: the badge becomes part of the link's accessible name ("Mostrador 1").
    const mostrador = page.getByRole("navigation", { name: "Secciones" }).locator('a[href="/mostrador/pedidos"]');
    await expect(mostrador.getByTestId("nav-badge")).toHaveCount(0);
    await expect(page.getByTestId("pending-app-banner")).toHaveCount(0);
    const before = await beeps(page);

    const t = await placeRetiroOrder({ paymentMethod: "cash" });
    const d = await placeDeliveryOrder({ paymentMethod: "cash" }); // the cashier approves delivery orders too: it counts
    await expect(mostrador.getByTestId("nav-badge")).toHaveAttribute("data-count", "2"); // live, no reload
    await expect(page.getByTestId("pending-app-banner")).toContainText("2 pedidos de la app por aprobar");
    await expect(page.getByTestId("shell-announcer")).toHaveText(new RegExp(`Nuevo pedido #(${t.number}|${d.number})`));
    await expect(page).toHaveTitle(/^\(2\) /);
    await expect.poll(() => beeps(page)).toBeGreaterThan(before);

    // Mostrador is the workspace page: it owns its own alert (never two) and shows no banner.
    await page.goto("/mostrador/pedidos");
    await expect(page.getByRole("status").filter({ hasText: "En vivo" })).toBeVisible();
    await expect(page.getByTestId("pending-app-banner")).toHaveCount(0);
    await expect(page.getByTestId("shell-announcer")).toHaveCount(0);
    await expect(page.getByTestId("sound-toggle")).toHaveCount(1); // the board's own, not a second one
    await expect(page.getByTestId("caja-announcer")).toHaveCount(1);
    await page.mouse.click(5, 5);
    await expect.poll(() => audioContexts(page)).toBe(1);
    const base = await beeps(page);
    const t2 = await placeRetiroOrder({ paymentMethod: "cash" });
    await expect(orderCard(page, t2.number)).toBeVisible();
    await expect.poll(() => beeps(page)).toBe(base + 1);
    await page.waitForTimeout(500);
    expect(await beeps(page)).toBe(base + 1); // exactly one beep: no second alert on the page
  });

  test("delivery manager on Rendición: approving is the cashier's job, so no badge and no alert for new web orders", async ({ browser, baseURL }) => {
    const ctx = await staffContext(browser, baseURL, "encargada");
    const page = await ctx.newPage();
    try {
      await page.goto("/delivery/rendicion");
      await expect(page.getByRole("status").filter({ hasText: "En vivo" })).toBeVisible();
      const link = page.getByRole("navigation", { name: "Secciones" }).getByRole("link", { name: "Gestión Delivery" });
      await placeRetiroOrder({ paymentMethod: "cash" });
      await placeDeliveryOrder({ paymentMethod: "cash" });
      await page.waitForTimeout(1000); // negative check: a live badge would have arrived by now
      await expect(link.getByTestId("nav-badge")).toHaveCount(0);
      await expect(page.getByTestId("shell-announcer")).not.toContainText("Nuevo pedido");
    } finally {
      await ctx.close();
    }
  });
});

test.describe("delivery por tarea — cajera", () => {
  test("a web delivery order is counted in the menu and title, approved by the cashier and then sits in En preparación with Agregar productos and Cancelar but no Listo", async ({ page }) => {
    await page.goto("/mostrador");
    await expect(page.getByRole("status").filter({ hasText: "En vivo" })).toBeVisible();
    const nav = page.getByRole("navigation", { name: "Secciones" }).locator('a[href="/mostrador/pedidos"]');
    const d = await placeDeliveryOrder({ paymentMethod: "cash" });
    await expect(nav.getByTestId("nav-badge")).toHaveAttribute("data-count", "1");
    await expect(page).toHaveTitle(/^\(1\) /);

    await openRetiro(page);
    await expect(page.getByTestId("pending-count")).toHaveText("1");
    await expect(page).toHaveTitle(/^\(1\) /);
    await typeDeliveryFee(orderCard(page, d.number));
    await orderCard(page, d.number).getByTestId("approve").click();
    await expect(orderCard(page, d.number)).toHaveCount(0);

    const card = dcard(page, d.number);
    await expect(card).toBeVisible();
    await expect(lane(page, "preparing")).toContainText("Delivery");
    await expect(card).toContainText("Delivery");
    await expect(card.getByRole("button", { name: /Agregar productos/ })).toBeVisible();
    await expect(card.getByRole("button", { name: /Cancelar el pedido/ })).toBeVisible();
    await expect(card.getByTestId("mark-ready")).toHaveCount(0);
  });

  test("the cashier corrects the envío on the preparing card: total follows and one updated delivery ticket prints; the delivery manager only reads it", async ({ page, browser, baseURL }) => {
    const o = await placeApproved({ fulfillment: "delivery", paymentMethod: "transfer" }); // envío $1.500
    const before = (await printJobsOf(o.id)).filter((j) => j.type === "delivery").length;
    await openPedidos(page);
    const input = dcard(page, o.number).getByTestId("delivery-fee-input");
    await expect(input).toHaveValue("1500");
    await input.fill("2000");
    await input.press("Enter");
    await expect.poll(async () => (await orderById(o.id)).deliveryFee).toBe(2000_00);
    const row = await orderById(o.id);
    expect(row.total).toBe(row.subtotal + 2000_00);
    await expect.poll(async () => (await printJobsOf(o.id)).filter((j) => j.type === "delivery").length).toBe(before + 1);
    const latest = (await printJobsOf(o.id)).filter((j) => j.type === "delivery").at(-1)!;
    const payload = JSON.stringify(latest.payload);
    expect(payload).toContain("TICKET ACTUALIZADO");
    expect(payload).toContain("Cobrar envío en efectivo");
    await expect(input).toHaveValue("2000"); // after the refresh

    const ctx = await staffContext(browser, baseURL, "encargada");
    try {
      const enc = await ctx.newPage();
      await enc.goto("/delivery");
      const card = dcard(enc, o.number);
      await expect(card.getByTestId("delivery-fee-readonly")).toHaveText(/Envío: \$\s?2\.000/);
      await expect(card.getByTestId("delivery-fee-input")).toHaveCount(0);
    } finally {
      await ctx.close();
    }
  });
});
