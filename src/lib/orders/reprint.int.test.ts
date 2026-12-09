import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { Client } from "pg";
import { closeDb } from "@/db/client";
import * as s from "@/db/schema";
import { resetDb, testDb } from "@/db/test-utils";
import { getEnv } from "@/lib/env";
import { placeWebOrder, seedMenuAndStaff, type Fx } from "@/test-support/orders";
import { approveOrder } from "./approve-order";
import { rejectOrder } from "./reject-order";
import { DELIVERY_STATION_NO_PRINT_MESSAGE } from "./print-kinds";
import { reprintAddonTicket, reprintOrder } from "./reprint";
import { loadPrintableOrder } from "./print-jobs";
import { renderKitchenTicket } from "@/domain/print-document";

const db = () => testDb();
let fx: Fx;

const reprint = (orderId: number, which: unknown, over: Partial<Parameters<typeof reprintOrder>[1]> = {}) =>
  reprintOrder(db(), { orderId, userId: fx.otherUserId, stationId: fx.stationId, which: which as "both", sector: null, ...over });
const approved = async (fulfillment: "delivery" | "takeaway" = "delivery", at: number = fx.stationId) => {
  const o = await placeWebOrder(fx, { paymentMethod: "transfer", fulfillment });
  await approveOrder(db(), { sector: null, orderId: o.id, userId: fx.userId, stationId: at, paymentVerified: true, deliveryFee: 1500_00 });
  return o;
};
const printableOf = (orderId: number) => db().transaction((tx) => loadPrintableOrder(tx, orderId));
const jobs = (orderId: number) =>
  db().select().from(s.printJobs).where(eq(s.printJobs.orderId, orderId)).orderBy(s.printJobs.id);
const events = (orderId: number) =>
  db().select().from(s.orderEvents).where(eq(s.orderEvents.orderId, orderId)).orderBy(s.orderEvents.id);

beforeEach(async () => {
  await resetDb();
  fx = await seedMenuAndStaff();
});
afterAll(closeDb);

describe("reprintOrder", () => {
  it("both: customer + delivery (what the approval printed), NEW jobs for the CURRENT station, payload re-rendered, event written", async () => {
    const o = await approved();
    const r = await reprint(o.id, "both");
    if (!r.ok) throw new Error(r.message);
    const all = await jobs(o.id);
    expect(all.slice(0, 2).map((j) => j.type)).toEqual(["customer", "delivery"]); // the approval
    expect(all).toHaveLength(4);
    const fresh = all.slice(2);
    expect(fresh.map((j) => j.id)).toEqual(r.data.printJobIds);
    expect(fresh.map((j) => j.type)).toEqual(["customer", "delivery"]);
    for (const j of fresh) expect(j).toMatchObject({ stationId: fx.stationId, status: "pending", attempts: 0 });
    expect(fresh[0].payload).toEqual(all[0].payload);
    expect(fresh[1].payload).toEqual(all[1].payload);
    expect(all.slice(0, 2).every((j) => j.stationId === fx.stationId)).toBe(true); // originals untouched
    const evs = await events(o.id);
    expect(evs.at(-1)).toMatchObject({
      fromStatus: "en_preparacion",
      toStatus: "en_preparacion",
      userId: fx.otherUserId,
      note: "Reimpresión (both)",
    });
  });

  it("delivery / customer create exactly one job of that type, with the right document", async () => {
    const o = await approved();
    await reprint(o.id, "delivery");
    await reprint(o.id, "customer");
    const fresh = (await jobs(o.id)).slice(2);
    expect(fresh.map((j) => j.type)).toEqual(["delivery", "customer"]);
    expect(JSON.stringify(fresh[0].payload)).not.toContain('"logo"');
    expect(JSON.stringify(fresh[0].payload)).toContain("Av. Siempreviva 742");
    expect(JSON.stringify(fresh[1].payload)).toContain('"logo"');
    expect(JSON.stringify(fresh[1].payload)).toContain("GRACIAS POR TU COMPRA");
    expect((await events(o.id)).slice(-2).map((e) => e.note)).toEqual(["Reimpresión (delivery)", "Reimpresión (customer)"]);
  });

  it("kitchen: exactly ONE kitchen job at the current station, whatever the order; the payload is the comanda", async () => {
    for (const [fulfillment, at] of [["delivery", fx.stationId], ["takeaway", fx.stationId]] as const) {
      const o = await approved(fulfillment, at);
      const before = await jobs(o.id);
      const r = await reprint(o.id, "kitchen", { stationId: at });
      if (!r.ok) throw new Error(r.message);
      const fresh = (await jobs(o.id)).slice(before.length);
      expect(fresh.map((j) => j.type)).toEqual(["kitchen"]);
      expect(fresh.map((j) => j.id)).toEqual(r.data.printJobIds);
      expect(fresh[0]).toMatchObject({ stationId: at, status: "pending", attempts: 0 });
      expect(fresh[0].payload).toEqual(JSON.parse(JSON.stringify(renderKitchenTicket((await printableOf(o.id))!))));
      const k = JSON.stringify(fresh[0].payload);
      expect(k).toContain(`PEDIDO #${o.number}`);
      expect(k).toContain(fulfillment === "delivery" ? "DELIVERY" : "RETIRO");
      expect(k).toContain("SIN CHEDDAR");
      expect((await events(o.id)).at(-1)?.note).toBe("Reimpresión (kitchen)");
    }
  });

  it("at a Mostrador station 'both' on a takeaway order is just the customer ticket (what its approval printed)", async () => {
    const o = await approved("takeaway", fx.stationId);
    expect((await jobs(o.id)).map((j) => j.type)).toEqual(["customer"]);
    const r = await reprint(o.id, "both", { stationId: fx.stationId });
    if (!r.ok) throw new Error(r.message);
    expect((await jobs(o.id)).slice(1).map((j) => j.type)).toEqual(["customer"]);
  });

  it("a delivery ticket only exists for delivery orders: takeaway and counter sales refuse it, writing nothing", async () => {
    const o = await approved("takeaway", fx.stationId);
    const before = (await jobs(o.id)).length;
    expect(await reprint(o.id, "delivery", { stationId: fx.stationId })).toEqual({
      ok: false,
      code: "VALIDATION",
      message: "Este pedido no es un delivery: no tiene ticket de delivery",
    });
    expect(await jobs(o.id)).toHaveLength(before);
    expect(await events(o.id)).toHaveLength(2);
  });

  it("goes to the CURRENT Mostrador station, not the approving one", async () => {
    const [m2] = await db().insert(s.stations).values({ name: "Mostrador 2", kind: "mostrador" }).returning({ id: s.stations.id });
    const o = await approved("delivery", fx.stationId);
    expect((await jobs(o.id)).map((j) => [j.type, j.stationId])).toEqual([["customer", fx.stationId], ["delivery", fx.stationId]]);
    const r = await reprint(o.id, "both", { stationId: m2.id });
    if (!r.ok) throw new Error(r.message);
    expect((await jobs(o.id)).slice(2).map((j) => [j.type, j.stationId])).toEqual([
      ["customer", m2.id],
      ["delivery", m2.id],
    ]);
  });

  it("a Delivery station never prints: NO_PRINTER_STATION, nothing written (order and add-on reprints)", async () => {
    const o = await approved("delivery");
    const before = (await jobs(o.id)).length;
    const events0 = (await events(o.id)).length;
    for (const which of ["both", "kitchen", "delivery", "customer"]) {
      expect(await reprint(o.id, which, { stationId: fx.otherStationId })).toMatchObject({
        ok: false,
        code: "NO_PRINTER_STATION",
        message: DELIVERY_STATION_NO_PRINT_MESSAGE,
      });
    }
    expect(await reprintAddonTicket(db(), { orderId: o.id, addonSeq: 1, userId: fx.userId, stationId: fx.otherStationId, sector: null })).toMatchObject({
      ok: false,
      code: "NO_PRINTER_STATION",
    });
    expect(await jobs(o.id)).toHaveLength(before);
    expect(await events(o.id)).toHaveLength(events0);
  });

  it("delivery reprint of a delivery order at a Mostrador station: exactly one delivery job", async () => {
    const o = await approved("delivery");
    const before = (await jobs(o.id)).length;
    const r = await reprint(o.id, "delivery", { stationId: fx.stationId });
    if (!r.ok) throw new Error(r.message);
    expect((await jobs(o.id)).slice(before).map((j) => [j.type, j.stationId])).toEqual([["delivery", fx.stationId]]);
  });

  it("the legacy 'ticket' kind is no longer accepted", async () => {
    const o = await approved();
    for (const which of ["ticket"]) expect(await reprint(o.id, which)).toMatchObject({ ok: false, code: "VALIDATION" });
  });

  it("works for later states too, but not for pending or cancelled orders", async () => {
    const delivered = await approved();
    await db().update(s.orders).set({ status: "entregado" }).where(eq(s.orders.id, delivered.id));
    expect(await reprint(delivered.id, "both")).toMatchObject({ ok: true });

    const pending = await placeWebOrder(fx);
    expect(await reprint(pending.id, "both")).toMatchObject({ ok: false, code: "INVALID_TRANSITION" });
    const cancelled = await placeWebOrder(fx);
    await rejectOrder(db(), { sector: null, orderId: cancelled.id, userId: fx.userId, reason: "motivo" });
    expect(await reprint(cancelled.id, "both")).toMatchObject({ ok: false, code: "INVALID_TRANSITION" });
    expect(await jobs(pending.id)).toHaveLength(0);
    expect(await jobs(cancelled.id)).toHaveLength(0);
  });

  it("STATION_REQUIRED without or with unknown station; nothing written", async () => {
    const o = await approved();
    for (const stationId of [null, 424242]) {
      expect(await reprint(o.id, "both", { stationId })).toEqual({
        ok: false,
        code: "STATION_REQUIRED",
        message: "Elegí tu estación para imprimir",
      });
    }
    expect(await jobs(o.id)).toHaveLength(2);
    expect(await events(o.id)).toHaveLength(2);
  });

  it("unknown order, bad which and bad ids are refused", async () => {
    const o = await approved();
    expect(await reprint(99999, "both")).toMatchObject({ ok: false, code: "NOT_FOUND" });
    for (const which of ["all", "", null, undefined, 3]) {
      expect(await reprint(o.id, which)).toMatchObject({ ok: false, code: "VALIDATION" });
    }
    expect(await reprint(-1, "both")).toMatchObject({ ok: false, code: "VALIDATION" });
    expect(await jobs(o.id)).toHaveLength(2);
  });

  it("notifies PRINT per job and ORDERS {event: updated} after commit", async () => {
    const o = await approved();
    const client = new Client({ connectionString: getEnv().DATABASE_URL });
    await client.connect();
    await client.query("LISTEN orders_changed");
    await client.query("LISTEN print_job_created");
    const got: { channel: string; payload: unknown }[] = [];
    client.on("notification", (n) => got.push({ channel: n.channel, payload: JSON.parse(n.payload ?? "null") }));
    try {
      const r = await reprint(o.id, "both");
      if (!r.ok) throw new Error(r.message);
      const end = Date.now() + 3000;
      while (got.length < 3 && Date.now() < end) await new Promise((res) => setTimeout(res, 25));
      expect(got.filter((g) => g.channel === "orders_changed").map((g) => g.payload)).toEqual([
        { orderId: o.id, status: "en_preparacion", event: "updated" },
      ]);
      expect(got.filter((g) => g.channel === "print_job_created").map((g) => g.payload)).toEqual(
        r.data.printJobIds.map((jobId) => ({ jobId, stationId: fx.stationId })),
      );
    } finally {
      await client.end();
    }
  });
});

describe("reprintOrder sector", () => {
  it("content is the counter's: the delivery sector is refused on a delivery order, the counter may reprint", async () => {
    const o = await approved("delivery");
    const before = (await jobs(o.id)).length;
    expect(await reprint(o.id, "both", { sector: "delivery" })).toMatchObject({ ok: false, code: "WRONG_SECTOR" });
    expect(await jobs(o.id)).toHaveLength(before);
    expect(await reprint(o.id, "both", { sector: "mostrador" })).toMatchObject({ ok: true });
  });
});

describe("reprintAddonTicket", () => {
  const addonReprint = (orderId: number, addonSeq: number, over: Partial<Parameters<typeof reprintAddonTicket>[1]> = {}) =>
    reprintAddonTicket(db(), { orderId, addonSeq, userId: fx.otherUserId, stationId: fx.stationId, sector: null, ...over });
  const withAddon = async (status: "confirmado" | "pendiente_pago" = "confirmado") => {
    const o = await approved();
    const [a] = await db().insert(s.orderAddons).values({ orderId: o.id, seq: 1, status, units: [], subtotal: 1 }).returning();
    await db().insert(s.orderItems).values({ orderId: o.id, productId: fx.melt, nameSnapshot: "Melt simple", unitPriceSnapshot: 1, notes: null, addonId: a.id });
    return o;
  };

  it("content is the counter's: the delivery sector is refused on a delivery order, the counter may reprint", async () => {
    const o = await withAddon();
    const before = (await jobs(o.id)).length;
    expect(await addonReprint(o.id, 1, { sector: "delivery" })).toMatchObject({ ok: false, code: "WRONG_SECTOR" });
    expect(await jobs(o.id)).toHaveLength(before);
    expect(await addonReprint(o.id, 1, { sector: "mostrador" })).toMatchObject({ ok: true });
  });

  it("queues ONLY the additional job (no delivery ticket) and writes the event", async () => {
    const o = await withAddon();
    const before = (await jobs(o.id)).length;
    const r = await addonReprint(o.id, 1);
    if (!r.ok) throw new Error(r.message);
    const fresh = (await jobs(o.id)).slice(before);
    expect(fresh.map((j) => j.type)).toEqual(["additional"]);
    expect(fresh.map((j) => j.id)).toEqual(r.data.printJobIds);
    expect((await events(o.id)).at(-1)).toMatchObject({ fromStatus: "en_preparacion", toStatus: "en_preparacion", note: "Reimpresión (adicional 1)" });
  });

  it("a full kitchen reprint tags the add-on units; a delivery reprint is marked as the updated ticket", async () => {
    const o = await withAddon();
    const before = (await jobs(o.id)).length;
    await reprint(o.id, "kitchen");
    await reprint(o.id, "delivery");
    const [kitchen, delivery] = (await jobs(o.id)).slice(before);
    expect(JSON.stringify(kitchen.payload)).toContain("MELT SIMPLE (ADICIONAL 1)");
    expect(JSON.stringify(delivery.payload)).toContain("TICKET ACTUALIZADO - reemplaza al anterior (incluye ADICIONAL 1)");
  });

  it("refuses unknown / unconfirmed add-ons, pending-approval orders and a missing station", async () => {
    const o = await withAddon("pendiente_pago");
    expect(await addonReprint(o.id, 1)).toMatchObject({ ok: false, code: "NOT_FOUND" });
    expect(await addonReprint(o.id, 9)).toMatchObject({ ok: false, code: "NOT_FOUND" });
    expect(await addonReprint(o.id, 1, { stationId: null })).toMatchObject({ ok: false, code: "STATION_REQUIRED" });
    const p = await placeWebOrder(fx);
    expect(await addonReprint(p.id, 1)).toMatchObject({ ok: false, code: "INVALID_TRANSITION" });
  });
});
