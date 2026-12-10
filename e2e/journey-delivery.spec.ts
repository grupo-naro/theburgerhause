import { expect, test } from "@playwright/test";
import { and, eq, inArray } from "drizzle-orm";
import * as s from "../src/db/schema";
import { formatARS } from "../src/domain/money";
import { freshStationToken, resetStationAgentState, settleStationJobs } from "./helpers/agent";
import { eventsOf, openDelivery, openRetiro, orderById, orderCard, parkPendingOrders, printJobsOf, recentRow, typeDeliveryFee } from "./helpers/caja";
import { choosePayment, fillCustomer, fillDelivery, submitButton, unique, uniquePhone } from "./helpers/checkout";
import { db, findStation, findUser, ordersOf } from "./helpers/db";
import { cadetGroup, cleanBoard, dcard, ensureCadet, lane, placeReady, routeOrder, runCleanups, tag } from "./helpers/despacho";
import { cleanupAgents, CUT_HEX, GS_V_0, INIT_HEX, latin1, launchAgent, printedFiles, readPrinted, staffContext, THANKS_TAIL_HEX } from "./helpers/journey";
import { modifierDelta, priceOf } from "./helpers/pos";
import { openDetail, retireCadets, settlementLines, settlementsOf } from "./helpers/rendicion";
import { shot } from "./helpers/shots";
import { cartCount, cta, gotoStore, modifierRow, openSheet, orderBar, sheetOf } from "./helpers/store";
import { currentStep, headline, openTracking } from "./helpers/tracking";

// A web delivery order is approved and printed at the Mostrador station by the cashier; the delivery manager (Delivery 1)
// only sets the tanda, marks it ready and dispatches it. Delivery stations never print.
const STATION = "Mostrador 1";
const DELIVERY_STATION = "Delivery 1";

test.use({ storageState: { cookies: [], origins: [] } });
test.afterEach(async () => {
  await cleanupAgents();
  await settleStationJobs(STATION);
  await settleStationJobs(DELIVERY_STATION);
  await runCleanups();
  await cleanBoard();
});
test.afterAll(async () => {
  await resetStationAgentState(STATION);
  await resetStationAgentState(DELIVERY_STATION);
});

/**
 * J1: a customer's web delivery order, from the phone to the cadet's cash settlement: the cashier (Mostrador 1) approves it and the
 * REAL print agent of her station prints the three tickets; the delivery manager (Gestión Delivery) sets the tanda, marks it ready and dispatches it.
 * One long test: a failure names the step that broke.
 */
test("J1 web delivery order end to end: customer, delivery manager, print agent, cadet, settlement @mobile", async ({ page, browser, baseURL }) => {
  test.setTimeout(240_000);
  await settleStationJobs(STATION);
  await settleStationJobs(DELIVERY_STATION);
  await parkPendingOrders();
  await cleanBoard();
  const name = unique("Journey");
  const phone = uniquePhone();
  const address = "Av. Journey 742, 5C";
  const ranchita = await priceOf("Ranchita simple");
  const melt = await priceOf("Melt simple");
  const dips = await modifierDelta("+ Dips de cheddar");
  const sinCheddar = await modifierDelta("Sin cheddar");
  // The envío depends on the zone: the customer sees "a confirmar", the cashier types it ($ 500) when approving.
  const productsTotal = 2 * ranchita + sinCheddar + dips + melt;
  const FEE = 500_00;
  const expectedTotal = productsTotal + FEE;
  const EXTRA_FEE = 1500_00; // the envío placeApproved types for the two extra orders

  const dispatchCtx = await staffContext(browser, baseURL, "encargada");
  const dispatch = await dispatchCtx.newPage();
  // The cashier's screen (Mostrador) approves it and prints it.
  const cashierCtx = await staffContext(browser, baseURL, "cajera");
  const cashier = await cashierCtx.newPage();
  const cadet = await ensureCadet(`Cadete ${tag()}`);

  try {
    let orderId = 0;
    let orderNumber = 0;
    let trackingUrl = "";

    // The print agent of the Mostrador station and both staff screens are up BEFORE the customer orders.
    const agent = launchAgent(baseURL!, await freshStationToken(STATION));
    await agent.log.waitFor("Agente conectado");
    await openRetiro(cashier);
    await expect(cashier.getByTestId("printer-indicator")).toHaveAttribute("data-online", "true");
    await openDelivery(dispatch);
    await expect(dispatch.getByTestId("printer-indicator")).toHaveCount(0); // the delivery manager has no printer

    await test.step("the customer builds a per-unit order on a phone and confirms (delivery + transfer)", async () => {
      await gotoStore(page);
      // Two Ranchita with DIFFERENT modifications (one sheet, two units) + a Melt.
      const sheet = await openSheet(page, "Ranchita simple");
      await sheet.getByRole("button", { name: "Aumentar cantidad" }).click();
      const units = sheet.getByTestId("unit-section");
      await expect(units).toHaveCount(2);
      await modifierRow(units.nth(0), "Sin cheddar").click();
      await units.nth(1).getByRole("button", { name: /Ranchita simple #2/ }).click();
      await modifierRow(units.nth(1), "+ Dips de cheddar").click();
      await cta(sheet).click();
      await expect(sheetOf(page)).toBeHidden();
      const meltSheet = await openSheet(page, "Melt simple");
      await cta(meltSheet).click();
      await expect(sheetOf(page)).toBeHidden();
      await expect(cartCount(page)).toHaveText("3");
      await orderBar(page).click();
      await expect(page).toHaveURL(/\/carrito$/);
      await page.getByTestId("cart-continue").click();
      await expect(page).toHaveURL(/\/checkout$/);
      await expect(submitButton(page)).toBeVisible();

      await fillDelivery(page, { address, crossStreets: "Mitre y Sarmiento", notes: "Portón verde" });
      await fillCustomer(page, name, phone);
      await choosePayment(page, "transfer");
      await expect(page.getByTestId("checkout-delivery-fee")).toHaveText("A confirmar según la zona");
      await expect(page.getByTestId("checkout-total")).toHaveText(formatARS(productsTotal));
      await submitButton(page).click();
      await expect(page).toHaveURL(/\/pedido\/[0-9a-f]{32}(\?nuevo=1)?$/);
      trackingUrl = new URL(page.url()).pathname;

      const [order] = await ordersOf(name);
      orderId = order.id;
      orderNumber = order.number;
      expect(order).toMatchObject({ channel: "web", fulfillment: "delivery", paymentMethod: "transfer", paymentStatus: "pending", status: "pendiente_aprobacion", total: productsTotal, deliveryFee: 0, deliveryFeeSet: false });
    });

    await test.step("the tracking page says Recibido; its polling runs on a controlled clock", async () => {
      await page.clock.install({ time: new Date() });
      await openTracking(page, trackingUrl);
      await expect(headline(page)).toHaveText("Recibimos tu pedido");
      await expect(page.getByTestId("order-number")).toHaveText(`#${orderNumber}`);
      await expect(currentStep(page)).toContainText("Recibido");
      await shot(page, "journey-1-tracking-received-mobile");
    });

    await test.step("the cashier sees the order LIVE (no reload), verifies the transfer and approves; the delivery manager has no pending list", async () => {
      const card = orderCard(cashier, orderNumber);
      await expect(card).toBeVisible(); // the page was opened before the customer ordered: it came through the live stream
      await expect(orderCard(dispatch, orderNumber)).toHaveCount(0);
      await expect(dispatch.getByTestId("tab-pending")).toHaveCount(0);
      await expect(card.getByTestId("customer")).toContainText(name);
      await expect(card.getByTestId("order-total")).toHaveText(formatARS(productsTotal));
      await expect(card.getByTestId("order-fee")).toHaveText("A confirmar según la zona");
      await expect(card.getByTestId("order-line")).toHaveCount(3);
      await expect(card.getByTestId("mod-chip")).toHaveText(["SIN CHEDDAR", "+ DIPS CHEDDAR"]);
      await card.getByRole("checkbox").check(); // "verifiqué la transferencia"
      await expect(card.getByTestId("approve")).toBeDisabled(); // no envío yet
      await expect(card.getByTestId("approve-hint")).toHaveText("Cargá el precio del envío para aprobar");
      await typeDeliveryFee(card, "500");
      await card.getByTestId("approve").click();
      await expect(card).toHaveCount(0);
      await expect(dcard(dispatch, orderNumber)).toBeVisible(); // it reaches the delivery manager's En preparación by the live stream
      await shot(cashier, "journey-1-delivery-approved");
    });

    await test.step("the real agent of Mostrador 1 prints the customer ticket with logo and thanks (it goes through the kitchen) and then the delivery ticket (ESC/POS bytes), in that order, no kitchen comanda, and nothing is queued for Delivery", async () => {
      await expect.poll(() => printedFiles(agent.outDir).length, { timeout: 15_000 }).toBe(2);
      const jobs = await printJobsOf(orderId);
      expect(jobs.map((j) => j.type)).toEqual(["customer", "delivery"]);
      const [customerJob, deliveryJob] = jobs;
      const station = await findStation(STATION);
      expect([customerJob.stationId, deliveryJob.stationId]).toEqual([station.id, station.id]);
      expect(customerJob.id).toBeLessThan(deliveryJob.id);
      const deliveryStation = await findStation(DELIVERY_STATION);
      expect(await db().select().from(s.printJobs).where(and(eq(s.printJobs.stationId, deliveryStation.id), eq(s.printJobs.orderId, orderId)))).toHaveLength(0);
      const delivery = readPrinted(agent.outDir, deliveryJob.id);
      const customer = readPrinted(agent.outDir, customerJob.id);
      for (const bytes of [delivery, customer]) {
        expect(bytes.subarray(0, 5).toString("hex")).toBe(INIT_HEX);
        expect(bytes.toString("hex").endsWith(CUT_HEX)).toBe(true);
      }
      const money = (n: number) => formatARS(n).replace(/ /g, " "); // the printer has no nbsp

      // Delivery (dispatch) ticket: the one that travels with the cadet. No logo, no thanks, no kitchen layout.
      const d = latin1(delivery);
      expect(delivery.includes(GS_V_0)).toBe(false);
      expect(d).toContain(`PEDIDO #${orderNumber}`);
      expect(d).toContain("DELIVERY");
      expect(d).toContain(`Cliente: ${name}`);
      expect(d).toContain("WhatsApp:"); // the phone line (exact digits depend on the normalization)
      expect(d).toContain(address);
      expect(d).toContain("Mitre y Sarmiento");
      expect(d).toContain("Port¢n verde"); // « Portón verde » in cp858
      expect(d).toContain("Pago: Transferencia (pagado)");
      expect(d).toContain(`Env¡o: ${money(FEE)}`); // « Envío » in cp858
      expect(d).toContain(`TOTAL: ${money(expectedTotal)}`);
      expect(d).toContain(`Cobrar env¡o: ${money(FEE)} (efectivo o transferencia)`); // the transfer covered the products
      expect(d).toContain(`Rendir al local: ${money(0)}`); // the envío is the cadet's
      expect(d).not.toContain("GRACIAS");
      expect(d).not.toContain("1) RANCHITA SIMPLE"); // no kitchen comanda layout
      // each unit with its modification right under it, customer-facing names
      const u1 = d.indexOf("Ranchita simple");
      const u2 = d.indexOf("Ranchita simple", u1 + 1);
      const u3 = d.indexOf("Melt simple");
      expect(u1).toBeGreaterThanOrEqual(0);
      expect(u2).toBeGreaterThan(u1);
      expect(u3).toBeGreaterThan(u2);
      expect(d.indexOf("Sin cheddar")).toBeGreaterThan(u1);
      expect(d.indexOf("Sin cheddar")).toBeLessThan(u2);
      expect(d.indexOf("+ Dips de cheddar")).toBeGreaterThan(u2);
      expect(d.indexOf("+ Dips de cheddar")).toBeLessThan(u3);

      // Customer ticket: logo raster FIRST (centered, GS v 0), then the brand, items, totals, and the thanks line last.
      const t = latin1(customer);
      expect(customer.subarray(0, 8).toString("hex")).toBe(INIT_HEX + "1b6101"); // init, cp858, centered: nothing before the logo
      expect(customer.subarray(8, 12).equals(GS_V_0)).toBe(true);
      expect(t).toContain("THE BURGER HOUSE 828");
      expect(t).toContain(`Cliente: ${name}`);
      expect(t).toContain(address);
      expect(t).toContain(`PEDIDO #${orderNumber}`); // the kitchen reads this ticket: number and every unit with its modification
      expect(t).toContain("Sin cheddar");
      expect(t).toContain("Pago: Transferencia (pagado)");
      expect(t).toContain(`TOTAL: ${money(expectedTotal)}`);
      expect(t.lastIndexOf("GRACIAS POR TU COMPRA")).toBeGreaterThan(t.lastIndexOf("Pago:"));
      expect(customer.toString("hex").endsWith(THANKS_TAIL_HEX)).toBe(true); // the thanks is the last thing before the cut
    });

    await test.step("the cashier's Recientes shows the print chip ok, live", async () => {
      await expect(recentRow(cashier, orderNumber).getByTestId("print-chip")).toHaveText("Impresión: ok");
    });

    await test.step("the customer's tracking page moves to the kitchen stage by itself (clock-driven polling)", async () => {
      await expect(async () => {
        await page.clock.runFor(8000);
        await expect(headline(page)).toHaveText("Estamos preparando tu pedido", { timeout: 1500 });
        await expect(currentStep(page)).toContainText("Listo");
      }).toPass({ timeout: 45_000 });
      await shot(page, "journey-1-tracking-preparing-mobile");
    });

    let extra: Awaited<ReturnType<typeof placeReady>>[] = [];
    await test.step("the cashier's board has the order in preparation without Listo; the delivery manager sets its tanda and marks it Listo; two more cash orders are ready", async () => {
      await expect(dcard(cashier, orderNumber)).toBeVisible();
      await expect(dcard(cashier, orderNumber).getByTestId("mark-ready")).toHaveCount(0);
      await expect(lane(dispatch, "preparing").locator(`[data-order-number="${orderNumber}"]`)).toBeVisible(); // her default tab
      await dcard(dispatch, orderNumber).getByTestId("tanda-input").fill("1");
      await dcard(dispatch, orderNumber).getByTestId("tanda-input").press("Enter");
      await dcard(dispatch, orderNumber).getByTestId("mark-ready").click();
      await dispatch.getByTestId("tab-ready").click();
      await expect(lane(dispatch, "ready-delivery").locator(`[data-order-number="${orderNumber}"]`)).toBeVisible();
      // two extra delivery orders paid in cash, approved and ready (set up through the cores)
      extra = [await placeReady({ fulfillment: "delivery", paymentMethod: "cash" }), await placeReady({ fulfillment: "delivery", paymentMethod: "cash" })];
      for (const e of extra) await expect(lane(dispatch, "ready-delivery").locator(`[data-order-number="${e.number}"]`)).toBeVisible();
    });

    await test.step("the three orders go to ONE cadet in ONE assignment; the customer sees 'En camino'", async () => {
      for (const n of [orderNumber, extra[0].number, extra[1].number]) await dcard(dispatch, n).getByTestId("select-order").check();
      const bar = dispatch.getByTestId("assign-bar");
      await expect(bar.getByTestId("assign-summary")).toContainText("3 pedidos");
      // the two cash orders + the envío of the transfer one
      await expect(bar.getByTestId("assign-cash")).toContainText(`Efectivo a cobrar ${formatARS(extra[0].total + extra[1].total + FEE)}`);
      await bar.getByTestId("cadet-select").selectOption(String(cadet.id));
      await bar.getByRole("button", { name: `Asignar a ${cadet.name}` }).click();
      await dispatch.getByTestId("tab-enroute").click();
      await expect(cadetGroup(dispatch, cadet.id).getByTestId("route-count")).toHaveText("3 pedidos");
      await expect(async () => {
        await page.clock.runFor(8000);
        await expect(currentStep(page)).toContainText("En camino", { timeout: 1500 });
      }).toPass({ timeout: 45_000 });
      await shot(page, "journey-1-tracking-en-camino-mobile");
    });

    await test.step("the encargada delivers the transfer order and both cash orders; the cash is settled by that same click", async () => {
      for (const n of [orderNumber, extra[0].number, extra[1].number]) {
        await routeOrder(dispatch, n).getByTestId("deliver").click();
        await expect(routeOrder(dispatch, n)).toHaveCount(0);
      }
      expect(await orderById(orderId)).toMatchObject({ status: "entregado", paymentStatus: "paid" });
      for (const e of extra) expect(await orderById(e.id)).toMatchObject({ status: "entregado", paymentStatus: "paid" });
    });

    // what the cadet hands in: the products of the two cash orders (every envío is the cadet's)
    const owed = extra[0].total - EXTRA_FEE + extra[1].total - EXTRA_FEE;
    await test.step("rendición: nothing is left to settle by hand; each cash order has its automatic settlement", async () => {
      expect(owed).toBe(2 * (ranchita + sinCheddar)); // from the seed prices
      await openDetail(dispatch, cadet.id);
      await expect(dispatch.getByTestId("owed-row")).toHaveCount(0);
      await expect(dispatch.getByTestId("owed-amount")).toHaveText(formatARS(0));
      await shot(dispatch, "journey-1-rendicion-al-dia");
    });

    await test.step("final state across the whole cycle (DB)", async () => {
      const encargada = await findUser("encargada");
      const cajera = await findUser("cajera");
      const station = await findStation(STATION);

      expect(await orderById(orderId)).toMatchObject({ status: "entregado", paymentStatus: "paid", approvedBy: cajera.id, stationId: station.id, cadetId: cadet.id, tanda: 1 });
      for (const e of extra) {
        expect(await orderById(e.id)).toMatchObject({ status: "entregado", paymentStatus: "paid", approvedBy: cajera.id, stationId: station.id, cadetId: cadet.id });
      }

      // print jobs: 2 per approved order (customer, delivery), all printed once by the real agent
      const ids = [orderId, ...extra.map((e) => e.id)];
      await expect
        .poll(async () => {
          const rows = await db().select().from(s.printJobs).where(inArray(s.printJobs.orderId, ids));
          return rows.length === 6 && rows.every((j) => j.status === "done" && j.attempts === 1);
        }, { timeout: 20_000 })
        .toBe(true);
      for (const id of ids) expect((await printJobsOf(id)).map((j) => j.type)).toEqual(["customer", "delivery"]);
      // nothing was ever queued for the Delivery station by any order of the journey (the two ready extras included)
      const deliveryStation = await findStation(DELIVERY_STATION);
      expect(await db().select().from(s.printJobs).where(and(eq(s.printJobs.stationId, deliveryStation.id), inArray(s.printJobs.orderId, ids)))).toHaveLength(0);

      // settlements: one automatic per cash order, for its products, exact, no shortage; the transfer one has none
      // (the transfer paid the products and the envío collected in cash is the cadet's)
      const settlements = await settlementsOf(cadet.id);
      expect(settlements).toHaveLength(2);
      expect(settlements.reduce((sum, st) => sum + st.amount, 0)).toBe(owed);
      for (const st of settlements) {
        expect(st).toMatchObject({ receivedAmount: st.amount, settledBy: encargada.id, note: "Rendición automática al entregar" });
      }
      const lines = (await Promise.all(settlements.map((st) => settlementLines(st.id)))).flat();
      expect(lines.map((l) => l.orderId).sort((a, b) => a - b)).toEqual(extra.map((e) => e.id).sort((a, b) => a - b));

      // the audit trail of the web order: complete, in order, by the right actors
      const events = await eventsOf(orderId);
      expect(events.map((e) => [e.fromStatus, e.toStatus])).toEqual([
        [null, "pendiente_aprobacion"],
        ["pendiente_aprobacion", "en_preparacion"],
        ["en_preparacion", "en_preparacion"], // the tanda, written by the delivery manager
        ["en_preparacion", "listo_despacho"],
        ["listo_despacho", "en_camino"],
        ["en_camino", "entregado"],
      ]);
      expect(events.map((e) => e.userId)).toEqual([null, cajera.id, encargada.id, encargada.id, encargada.id, encargada.id]);
      for (let i = 1; i < events.length; i++) expect(events[i].at.getTime()).toBeGreaterThanOrEqual(events[i - 1].at.getTime());
    });
  } finally {
    await cashierCtx.close();
    await dispatchCtx.close();
    await retireCadets([cadet.id]);
  }
});
