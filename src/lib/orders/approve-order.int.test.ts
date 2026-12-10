import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { eq, sql } from "drizzle-orm";
import { Client } from "pg";
import { closeDb } from "@/db/client";
import * as s from "@/db/schema";
import { resetDb, testDb } from "@/db/test-utils";
import { formatARS } from "@/domain/money";
import { renderCustomerTicket, renderDeliveryTicket } from "@/domain/print-document";
import { getEnv } from "@/lib/env";
import { placeWebOrder, seedMenuAndStaff, type Fx } from "@/test-support/orders";
import { approveOrder, DELIVERY_FEE_REQUIRED_MESSAGE, ORDER_CHANGED_MESSAGE } from "./approve-order";
import { editPendingOrder } from "./order-edit";
import { orderToPrintable } from "./printable";
import { DELIVERY_STATION_NO_PRINT_MESSAGE } from "./print-kinds";

const db = () => testDb();
let fx: Fx;

// deliveryFee: the cashier types the envío of a delivery order to approve it (ignored for takeaway).
const approve = (orderId: number, over: Partial<Parameters<typeof approveOrder>[1]> = {}) =>
  approveOrder(db(), { orderId, userId: fx.userId, stationId: fx.stationId /* Mostrador station: the only kind that prints */, paymentVerified: false, sector: null, deliveryFee: 1500_00, ...over });
const deliveryPayload = async (orderId: number) => JSON.stringify((await jobs(orderId)).find((j) => j.type === "delivery")!.payload);
const order = async (id: number) => (await db().select().from(s.orders).where(eq(s.orders.id, id)))[0];
const jobs = (orderId?: number) =>
  orderId
    ? db().select().from(s.printJobs).where(eq(s.printJobs.orderId, orderId)).orderBy(s.printJobs.id)
    : db().select().from(s.printJobs);
const events = (orderId: number) =>
  db().select().from(s.orderEvents).where(eq(s.orderEvents.orderId, orderId)).orderBy(s.orderEvents.id);

async function dropFailureTriggers() {
  await db().execute(sql.raw("DROP FUNCTION IF EXISTS boom_commit() CASCADE;"));
}

beforeEach(async () => {
  await dropFailureTriggers();
  await resetDb();
  fx = await seedMenuAndStaff();
});
afterEach(dropFailureTriggers);
afterAll(async () => {
  await dropFailureTriggers();
  await closeDb();
});

describe("approveOrder: expectedTotal (the total the approver saw)", () => {
  it("an edit raised the total: approving with the stale total is refused and nothing changes", async () => {
    const o = await placeWebOrder(fx, { paymentMethod: "transfer" });
    const seen = (await order(o.id)).total;
    const edited = await editPendingOrder(db(), { orderId: o.id, userId: fx.otherUserId, sector: null, removeItemIds: [], addUnits: [{ productId: fx.melt, modifierIds: [], note: "" }] });
    if (!edited.ok) throw new Error(edited.message);
    expect(edited.data.total).toBeGreaterThan(seen);
    const eventsBefore = (await events(o.id)).length;

    const r = await approve(o.id, { paymentVerified: true, expectedTotal: seen });
    expect(r).toEqual({ ok: false, code: "INVALID_STATE", message: ORDER_CHANGED_MESSAGE });
    expect(await order(o.id)).toMatchObject({ status: "pendiente_aprobacion", paymentStatus: "pending", approvedBy: null, stationId: null, total: edited.data.total });
    expect(await jobs(o.id)).toHaveLength(0);
    expect(await events(o.id)).toHaveLength(eventsBefore);

    expect(await approve(o.id, { paymentVerified: true, expectedTotal: edited.data.total })).toMatchObject({ ok: true, data: { paymentStatus: "paid" } });
  });

  it("approving with the right total works; an already approved order still answers INVALID_TRANSITION", async () => {
    const o = await placeWebOrder(fx);
    const { total } = await order(o.id);
    expect(await approve(o.id, { expectedTotal: total })).toMatchObject({ ok: true });
    expect(await approve(o.id, { expectedTotal: total + 1 })).toMatchObject({ ok: false, code: "INVALID_TRANSITION" });
  });
});

describe("approveOrder: the envío the cashier types (by zone)", () => {
  it("a delivery order with the envío undecided cannot be approved without it: nothing changes", async () => {
    const o = await placeWebOrder(fx, { paymentMethod: "cash" });
    expect(await approve(o.id, { deliveryFee: undefined })).toEqual({ ok: false, code: "VALIDATION", message: DELIVERY_FEE_REQUIRED_MESSAGE });
    expect(await order(o.id)).toMatchObject({ status: "pendiente_aprobacion", deliveryFee: 0, deliveryFeeSet: false });
    expect(await jobs(o.id)).toHaveLength(0);
  });

  it("approving with the envío writes it and the total; the delivery ticket shows it and the cash to collect", async () => {
    const o = await placeWebOrder(fx, { paymentMethod: "cash" });
    const { subtotal } = await order(o.id);
    expect(await approve(o.id, { deliveryFee: 500_00 })).toMatchObject({ ok: true });
    expect(await order(o.id)).toMatchObject({ deliveryFee: 500_00, deliveryFeeSet: true, total: subtotal + 500_00 });
    const d = await deliveryPayload(o.id);
    expect(d).toContain(`Envío: ${formatARS(500_00)}`);
    expect(d).toContain(`TOTAL: ${formatARS(subtotal + 500_00)}`);
    expect(d).toContain(`Efectivo: cobrar ${formatARS(subtotal + 500_00)}`);
  });

  it("$0 is a valid envío (zona sin cargo): the ticket says sin cargo", async () => {
    const o = await placeWebOrder(fx, { paymentMethod: "cash" });
    const { subtotal } = await order(o.id);
    expect(await approve(o.id, { deliveryFee: 0 })).toMatchObject({ ok: true });
    expect(await order(o.id)).toMatchObject({ deliveryFee: 0, deliveryFeeSet: true, total: subtotal });
    expect(await deliveryPayload(o.id)).toContain("Envío: sin cargo");
  });

  it("a transfer order: the transfer covers the products, the cadet collects the envío in cash", async () => {
    const o = await placeWebOrder(fx, { paymentMethod: "transfer" });
    expect(await approve(o.id, { paymentVerified: true, deliveryFee: 500_00 })).toMatchObject({ ok: true, data: { paymentStatus: "paid" } });
    const d = await deliveryPayload(o.id);
    expect(d).toContain("Pago: Transferencia (pagado)");
    expect(d).toContain(`Cobrar envío: ${formatARS(500_00)} (efectivo o transferencia)`);
    expect(d).not.toContain("Efectivo: cobrar");
  });

  it("expectedTotal is the total the cashier saw BEFORE typing the envío; a stale one is still refused", async () => {
    const o = await placeWebOrder(fx, { paymentMethod: "cash" });
    const seen = (await order(o.id)).total;
    expect(await approve(o.id, { expectedTotal: seen + 1, deliveryFee: 500_00 })).toMatchObject({ ok: false, code: "INVALID_STATE" });
    expect(await approve(o.id, { expectedTotal: seen, deliveryFee: 500_00 })).toMatchObject({ ok: true });
  });

  it("a legacy order whose envío was already decided keeps it when none is sent, and takes the typed one otherwise", async () => {
    const a = await placeWebOrder(fx, { paymentMethod: "cash" });
    const b = await placeWebOrder(fx, { paymentMethod: "cash" });
    for (const id of [a.id, b.id]) {
      await db().update(s.orders).set({ deliveryFee: 1500_00, deliveryFeeSet: true, total: sql`${s.orders.subtotal} + 150000` }).where(eq(s.orders.id, id));
    }
    expect(await approve(a.id, { deliveryFee: undefined })).toMatchObject({ ok: true });
    expect(await order(a.id)).toMatchObject({ deliveryFee: 1500_00 });
    expect(await approve(b.id, { deliveryFee: 900_00 })).toMatchObject({ ok: true });
    const ob = await order(b.id);
    expect(ob).toMatchObject({ deliveryFee: 900_00, total: ob.subtotal + 900_00 });
  });

  it("a takeaway order ignores an envío", async () => {
    const o = await placeWebOrder(fx, { fulfillment: "takeaway", paymentMethod: "cash" });
    expect(await approve(o.id, { deliveryFee: 500_00 })).toMatchObject({ ok: true });
    const t = await order(o.id);
    expect(t).toMatchObject({ deliveryFee: 0, total: t.subtotal });
  });

  it("an out-of-range envío is refused", async () => {
    const o = await placeWebOrder(fx, { paymentMethod: "cash" });
    expect(await approve(o.id, { deliveryFee: -1 })).toMatchObject({ ok: false, code: "VALIDATION" });
    expect(await approve(o.id, { deliveryFee: 100_000_001 })).toMatchObject({ ok: false, code: "VALIDATION" });
  });
});

describe("approveOrder: payment rules and state", () => {
  it("cash: en_preparacion, stays pending, approval columns set", async () => {
    const o = await placeWebOrder(fx, { paymentMethod: "cash" });
    const r = await approve(o.id);
    expect(r).toMatchObject({
      ok: true,
      data: { orderId: o.id, number: o.number, status: "en_preparacion", paymentStatus: "pending" },
    });
    const row = await order(o.id);
    expect(row).toMatchObject({
      status: "en_preparacion",
      paymentStatus: "pending",
      approvedBy: fx.userId,
      stationId: fx.stationId,
    });
    expect(row.approvedAt).toBeInstanceOf(Date);
  });

  it("transfer verified: paid", async () => {
    const o = await placeWebOrder(fx, { paymentMethod: "transfer", fulfillment: "takeaway" });
    const r = await approve(o.id, { paymentVerified: true });
    expect(r).toMatchObject({ ok: true, data: { paymentStatus: "paid" } });
    expect((await order(o.id)).paymentStatus).toBe("paid");
  });

  it("transfer WITHOUT paymentVerified: VALIDATION and nothing changes", async () => {
    const o = await placeWebOrder(fx, { paymentMethod: "transfer" });
    const before = await order(o.id);
    const r = await approve(o.id, { paymentVerified: false });
    expect(r).toEqual({ ok: false, code: "VALIDATION", message: "Confirmá que verificaste la acreditación del pago" });
    expect(await order(o.id)).toEqual(before);
    expect(await jobs()).toHaveLength(0);
    expect((await events(o.id)).map((e) => e.toStatus)).toEqual(["pendiente_aprobacion"]);
  });

  it("writes the order event with the user and no note", async () => {
    const o = await placeWebOrder(fx);
    await approve(o.id);
    const evs = await events(o.id);
    expect(evs).toHaveLength(2);
    expect(evs[1]).toMatchObject({
      fromStatus: "pendiente_aprobacion",
      toStatus: "en_preparacion",
      userId: fx.userId,
      note: null,
    });
  });

  it("paymentVerified is irrelevant for cash (still pending)", async () => {
    const o = await placeWebOrder(fx, { paymentMethod: "cash" });
    expect(await approve(o.id, { paymentVerified: true })).toMatchObject({ ok: true, data: { paymentStatus: "pending" } });
  });
});

describe("approveOrder: print jobs", () => {
  // fx.stationId = Mostrador station, fx.otherStationId = Delivery station.
  for (const [fulfillment, paymentMethod, station, expected] of [
    ["delivery", "cash", "stationId", ["customer", "delivery"]], // the counter approves delivery orders: customer (through the kitchen) + delivery there
    ["delivery", "transfer", "stationId", ["customer", "delivery"]],
    ["takeaway", "cash", "stationId", ["customer"]],
    ["takeaway", "transfer", "stationId", ["customer"]],
  ] as const) {
    it(`${fulfillment}/${paymentMethod} approved at a Mostrador station: ${expected.join(" + ")}`, async () => {
      const o = await placeWebOrder(fx, { fulfillment, paymentMethod });
      const r = await approve(o.id, { paymentVerified: true, stationId: fx[station] });
      if (!r.ok) throw new Error(r.message);
      const js = await jobs(o.id);
      expect(js.map((j) => j.type)).toEqual(expected);
      expect(js.map((j) => j.id)).toEqual(r.data.printJobIds);
      for (const j of js) expect(j).toMatchObject({ stationId: fx[station], status: "pending", attempts: 0 });

      const row = await order(o.id);
      const items = await db().select().from(s.orderItems).where(eq(s.orderItems.orderId, o.id));
      const mods = await db().select().from(s.orderItemModifiers);
      const printable = orderToPrintable(row, items.map((i) => ({ ...i, addonSeq: null })), mods);
      const byType = Object.fromEntries(js.map((j) => [j.type, j.payload]));
      const hasDelivery = expected.length === 2;
      if (hasDelivery) expect(byType.delivery).toEqual(JSON.parse(JSON.stringify(renderDeliveryTicket(printable))));
      expect(byType.kitchen).toBeUndefined(); // no separate kitchen comanda: the customer ticket goes through the kitchen
      expect(byType.customer).toEqual(JSON.parse(JSON.stringify(renderCustomerTicket(printable))));
      expect(js.some((j) => j.type === "ticket")).toBe(false);

      const ticket = JSON.stringify(byType.customer);
      expect(ticket).toContain('{"type":"logo"}');
      expect(ticket).toContain("GRACIAS POR TU COMPRA");
      expect(ticket).toContain(
        paymentMethod === "transfer" ? "Pago: Transferencia (pagado)" : "Pago: Efectivo (pendiente de cobro)",
      );
      if (hasDelivery) {
        const d = JSON.stringify(byType.delivery);
        expect(d).toContain("Av. Siempreviva 742");
        expect(d).toContain(row.whatsapp!);
        expect(d).toContain(paymentMethod === "transfer" ? "Pago: Transferencia (pagado)" : "Efectivo: cobrar");
        expect(d).not.toContain('"logo"');
        expect(d).not.toContain("GRACIAS");
        expect(d).toContain("Sin cheddar"); // modifications of the unit, in customer-facing wording
        expect(d).toContain("Nota: bien cocida");
      }
    });
  }

  it("a Delivery station never prints: NO_PRINTER_STATION, the order stays pending and nothing is written", async () => {
    const o = await placeWebOrder(fx, { fulfillment: "delivery" });
    const r = await approve(o.id, { stationId: fx.otherStationId, sector: null });
    expect(r).toMatchObject({ ok: false, code: "NO_PRINTER_STATION", message: DELIVERY_STATION_NO_PRINT_MESSAGE });
    expect((await order(o.id)).status).toBe("pendiente_aprobacion");
    expect(await jobs(o.id)).toEqual([]);
    expect((await events(o.id)).some((e) => e.toStatus === "en_preparacion")).toBe(false);
  });

  it("print payloads keep the ORIGINAL snapshot names and prices after the catalog changes", async () => {
    const o = await placeWebOrder(fx, { paymentMethod: "cash" });
    await db().update(s.products).set({ name: "Renombrada XYZ", price: 1 }).where(eq(s.products.id, fx.ranchita));
    await db().update(s.modifiers).set({ name: "Otro nombre", priceDelta: 999_99 }).where(eq(s.modifiers.id, fx.dips));
    const r = await approve(o.id);
    if (!r.ok) throw new Error(r.message);
    const js = await jobs(o.id);
    const all = JSON.stringify(js.map((j) => j.payload));
    expect(all).toContain("Ranchita simple");
    expect(all).not.toContain("Renombrada XYZ");
    expect(all).not.toContain("Otro nombre");
    const row = await order(o.id);
    expect(JSON.stringify(js[1].payload)).toContain(`TOTAL: ${formatARS(row.total)}`);
    expect(row.total).toBeGreaterThan(20000_00);
  });

  it("uses the station of the approver, not any other", async () => {
    const o = await placeWebOrder(fx);
    await approve(o.id, { stationId: fx.stationId });
    expect((await jobs(o.id)).every((j) => j.stationId === fx.stationId)).toBe(true);
    expect((await order(o.id)).stationId).toBe(fx.stationId);
  });
});

describe("approveOrder: refusals leave no trace", () => {
  it("no station / unknown station -> STATION_REQUIRED", async () => {
    const o = await placeWebOrder(fx);
    for (const stationId of [null, 987654]) {
      expect(await approve(o.id, { stationId })).toEqual({
        ok: false,
        code: "STATION_REQUIRED",
        message: "Elegí tu estación para imprimir",
      });
    }
    expect((await order(o.id)).status).toBe("pendiente_aprobacion");
    expect(await jobs()).toHaveLength(0);
  });

  it("unknown order -> NOT_FOUND; bad input -> VALIDATION", async () => {
    expect(await approve(424242)).toMatchObject({ ok: false, code: "NOT_FOUND" });
    expect(await approve(-1)).toMatchObject({ ok: false, code: "VALIDATION" });
    expect(await approve(1.5)).toMatchObject({ ok: false, code: "VALIDATION" });
    expect(await approve(1, { userId: 0 })).toMatchObject({ ok: false, code: "VALIDATION" });
    expect(await approve(1, { paymentVerified: "yes" as unknown as boolean })).toMatchObject({
      ok: false,
      code: "VALIDATION",
    });
    expect(await jobs()).toHaveLength(0);
  });

  it("already approved order: INVALID_TRANSITION and no extra jobs", async () => {
    const o = await placeWebOrder(fx);
    await approve(o.id);
    expect(await approve(o.id)).toEqual({
      ok: false,
      code: "INVALID_TRANSITION",
      message: "Este pedido ya está en preparación",
    });
    expect(await jobs(o.id)).toHaveLength(2);
  });

  it("cancelled order cannot be approved", async () => {
    const o = await placeWebOrder(fx);
    await db().update(s.orders).set({ status: "cancelado" }).where(eq(s.orders.id, o.id));
    expect(await approve(o.id)).toMatchObject({ ok: false, code: "INVALID_TRANSITION" });
    expect(await jobs()).toHaveLength(0);
  });
});

describe("approveOrder: Review Focus 2 (double click / race)", () => {
  it("5 parallel approvals: one ok, four INVALID_TRANSITION, exactly 2 jobs and 1 approval event", async () => {
    const o = await placeWebOrder(fx, { paymentMethod: "transfer" });
    const rs = await Promise.all(Array.from({ length: 5 }, () => approve(o.id, { paymentVerified: true })));
    expect(rs.filter((r) => r.ok)).toHaveLength(1);
    expect(rs.filter((r) => !r.ok && r.code === "INVALID_TRANSITION")).toHaveLength(4);
    expect(await jobs(o.id)).toHaveLength(2);
    expect((await events(o.id)).filter((e) => e.toStatus === "en_preparacion")).toHaveLength(1);
  });
});

describe("approveOrder: notifications", () => {
  async function listen() {
    const client = new Client({ connectionString: getEnv().DATABASE_URL });
    await client.connect();
    await client.query("LISTEN orders_changed");
    await client.query("LISTEN print_job_created");
    const received: { channel: string; payload: unknown }[] = [];
    client.on("notification", (n) => received.push({ channel: n.channel, payload: JSON.parse(n.payload ?? "null") }));
    return { client, received };
  }
  const waitFor = async (pred: () => boolean, ms = 3000) => {
    const end = Date.now() + ms;
    while (!pred() && Date.now() < end) await new Promise((r) => setTimeout(r, 25));
  };

  it("after commit: one ORDERS status event and two PRINT events (customer, delivery)", async () => {
    const o = await placeWebOrder(fx);
    const { client, received } = await listen();
    try {
      received.length = 0;
      const r = await approve(o.id);
      if (!r.ok) throw new Error(r.message);
      await waitFor(() => received.length >= 3);
      await waitFor(() => received.length > 3, 150); // short negative wait: nothing extra arrives
      expect(received.filter((x) => x.channel === "orders_changed")).toEqual([
        { channel: "orders_changed", payload: { orderId: o.id, status: "en_preparacion", event: "status" } },
      ]);
      const prints = received.filter((x) => x.channel === "print_job_created").map((x) => x.payload);
      expect(prints).toEqual(r.data.printJobIds.map((jobId) => ({ jobId, stationId: fx.stationId })));
    } finally {
      await client.end();
    }
  });

  it("refused approvals emit nothing", async () => {
    const o = await placeWebOrder(fx, { paymentMethod: "transfer" });
    const { client, received } = await listen();
    try {
      received.length = 0;
      await approve(o.id, { paymentVerified: false });
      await approve(o.id, { stationId: null });
      await waitFor(() => received.length > 0, 400);
      expect(received).toEqual([]);
    } finally {
      await client.end();
    }
  });

  it("a commit that FAILS after the notifies rolls back everything and emits nothing", async () => {
    const o = await placeWebOrder(fx);
    const { client, received } = await listen();
    try {
      received.length = 0;
      await db().execute(
        sql.raw(`
          CREATE FUNCTION boom_commit() RETURNS trigger AS $$ BEGIN RAISE EXCEPTION 'boom at commit'; END $$ LANGUAGE plpgsql;
          CREATE CONSTRAINT TRIGGER boom_commit_trg AFTER INSERT ON print_jobs
            DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION boom_commit();`),
      );
      const r = await approve(o.id);
      expect(r).toMatchObject({ ok: false, code: "UNEXPECTED" });
      expect(JSON.stringify(r)).not.toContain("boom");
      await waitFor(() => received.length > 0, 600);
      expect(received).toEqual([]);
      expect((await order(o.id)).status).toBe("pendiente_aprobacion");
      expect(await jobs()).toHaveLength(0);
      expect((await events(o.id)).map((e) => e.toStatus)).toEqual(["pendiente_aprobacion"]);

      await dropFailureTriggers();
      expect(await approve(o.id)).toMatchObject({ ok: true });
      await waitFor(() => received.length >= 3);
      expect(received).toHaveLength(3);
    } finally {
      await client.end();
    }
  });
});
