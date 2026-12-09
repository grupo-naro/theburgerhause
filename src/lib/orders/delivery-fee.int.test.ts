import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { closeDb } from "@/db/client";
import * as s from "@/db/schema";
import { resetDb, testDb } from "@/db/test-utils";
import { formatARS } from "@/domain/money";
import { orderEventsOf, orderRow, preparingWebOrder } from "@/test-support/dispatch";
import { seedMenuAndStaff, type Fx } from "@/test-support/orders";
import { addOrderAddon } from "./addons";
import { DELIVERY_FEE_STATE_MESSAGE, setDeliveryFee } from "./delivery-fee";

const db = () => testDb();
let fx: Fx;

const setFee = (orderId: number, fee: number, over: Partial<Parameters<typeof setDeliveryFee>[1]> = {}) =>
  setDeliveryFee(db(), { orderId, userId: fx.userId, sector: null, stationId: fx.stationId, fee, ...over });
const jobsOf = (orderId: number) => db().select().from(s.printJobs).where(eq(s.printJobs.orderId, orderId)).orderBy(s.printJobs.id);

beforeEach(async () => {
  await resetDb();
  fx = await seedMenuAndStaff();
});
afterAll(closeDb);

describe("setDeliveryFee: the cashier corrects the envío before the order leaves", () => {
  it("writes the envío and the total, leaves an event and re-prints ONE updated delivery ticket at the Mostrador station", async () => {
    const o = await preparingWebOrder(fx, { fulfillment: "delivery", paymentMethod: "cash" }); // approved with $ 1.500
    const before = await orderRow(o.id);
    const jobsBefore = (await jobsOf(o.id)).length;

    const r = await setFee(o.id, 2000_00);
    expect(r).toMatchObject({ ok: true, data: { orderId: o.id, deliveryFee: 2000_00, total: before.subtotal + 2000_00 } });
    expect(await orderRow(o.id)).toMatchObject({ deliveryFee: 2000_00, deliveryFeeSet: true, total: before.subtotal + 2000_00 });
    expect((await orderEventsOf(o.id)).at(-1)).toMatchObject({
      fromStatus: "en_preparacion",
      toStatus: "en_preparacion",
      note: `Envío: ${formatARS(2000_00)} (antes: ${formatARS(1500_00)})`,
    });
    const jobs = await jobsOf(o.id);
    expect(jobs).toHaveLength(jobsBefore + 1);
    const last = jobs.at(-1)!;
    expect(last).toMatchObject({ type: "delivery", stationId: fx.stationId, status: "pending" });
    const payload = JSON.stringify(last.payload);
    expect(payload).toContain("TICKET ACTUALIZADO - reemplaza al anterior");
    expect(payload).toContain(`Envío: ${formatARS(2000_00)}`);
    expect(payload).toContain(`TOTAL: ${formatARS(before.subtotal + 2000_00)}`);
  });

  it("after a confirmed add-on: the re-printed ticket keeps the add-on items and the total is subtotal + new envío", async () => {
    const o = await preparingWebOrder(fx, { fulfillment: "delivery", paymentMethod: "cash" });
    const added = await addOrderAddon(db(), {
      orderId: o.id,
      userId: fx.userId,
      sector: null,
      stationId: fx.stationId,
      idempotencyKey: crypto.randomUUID(),
      units: [{ productId: fx.melt, modifierIds: [], note: "" }],
    });
    if (!added.ok) throw new Error(added.message);
    const withAddon = await orderRow(o.id);

    expect(await setFee(o.id, 0)).toMatchObject({ ok: true, data: { total: withAddon.subtotal } });
    expect(await orderRow(o.id)).toMatchObject({ deliveryFee: 0, total: withAddon.subtotal });
    const payload = JSON.stringify((await jobsOf(o.id)).at(-1)!.payload);
    expect(payload).toContain("(incluye ADICIONAL 1)");
    expect(payload).toContain("Envío: sin cargo");
    expect(payload).toContain(`TOTAL: ${formatARS(withAddon.subtotal)}`);
  });

  it("the same envío is a successful no-op: no event, no ticket", async () => {
    const o = await preparingWebOrder(fx, { fulfillment: "delivery" });
    const events = (await orderEventsOf(o.id)).length;
    const jobs = (await jobsOf(o.id)).length;
    expect(await setFee(o.id, 1500_00)).toMatchObject({ ok: true, data: { deliveryFee: 1500_00 } });
    expect(await orderEventsOf(o.id)).toHaveLength(events);
    expect(await jobsOf(o.id)).toHaveLength(jobs);
  });

  it("only the counter side edits it: the delivery manager's sector is refused", async () => {
    const o = await preparingWebOrder(fx, { fulfillment: "delivery" });
    expect(await setFee(o.id, 2000_00, { sector: "delivery" })).toMatchObject({ ok: false, code: "WRONG_SECTOR" });
    expect(await orderRow(o.id)).toMatchObject({ deliveryFee: 1500_00 });
  });

  it("a takeaway order has no envío", async () => {
    const o = await preparingWebOrder(fx, { fulfillment: "takeaway" });
    expect(await setFee(o.id, 2000_00)).toMatchObject({ ok: false, code: "VALIDATION" });
  });

  it("an order that already left cannot change its envío", async () => {
    const o = await preparingWebOrder(fx, { fulfillment: "delivery" });
    await db().update(s.orders).set({ status: "en_camino" }).where(eq(s.orders.id, o.id));
    expect(await setFee(o.id, 2000_00)).toEqual({ ok: false, code: "INVALID_STATE", message: DELIVERY_FEE_STATE_MESSAGE });
    expect(DELIVERY_FEE_STATE_MESSAGE).toBe("El envío solo se puede cambiar mientras el pedido está en preparación o listo para despacho.");
  });

  it.each([-1, 100_000_001, 1.5])("an out-of-range envío (%d) is refused", async (fee) => {
    const o = await preparingWebOrder(fx, { fulfillment: "delivery" });
    expect(await setFee(o.id, fee)).toMatchObject({ ok: false, code: "VALIDATION" });
  });

  it("acting from a Delivery station: the ticket goes to the order's Mostrador station", async () => {
    const o = await preparingWebOrder(fx, { fulfillment: "delivery" });
    expect(await setFee(o.id, 2000_00, { stationId: fx.otherStationId })).toMatchObject({ ok: true });
    expect((await jobsOf(o.id)).at(-1)).toMatchObject({ type: "delivery", stationId: fx.stationId });
  });
});
