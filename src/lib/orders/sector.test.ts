import { describe, expect, it } from "vitest";
import {
  WRONG_SECTOR_MESSAGE,
  actorSectorFor,
  decideTask,
  sectorOfFulfillment,
  sectorOfOrder,
  stationAllowedForRole,
  type OrderTask,
  type Sector,
} from "./sector";
import type { Fulfillment } from "@/domain/order-status";

describe("sectorOfFulfillment / sectorOfOrder", () => {
  it("delivery orders belong to the delivery sector", () => {
    expect(sectorOfFulfillment("delivery")).toBe("delivery");
  });
  it("takeaway orders belong to the counter (mostrador) sector", () => {
    expect(sectorOfFulfillment("takeaway")).toBe("mostrador");
  });
  it("counter sales (always takeaway) belong to mostrador", () => {
    expect(sectorOfOrder({ fulfillment: "takeaway" })).toBe("mostrador");
    expect(sectorOfOrder({ fulfillment: "delivery" })).toBe("delivery");
  });
});

describe("actorSectorFor", () => {
  it("admin is exempt (null) whatever the station", () => {
    expect(actorSectorFor("admin", null)).toEqual({ ok: true, sector: null });
    expect(actorSectorFor("admin", "delivery")).toEqual({ ok: true, sector: null });
  });
  it("staff work in the sector of their station kind", () => {
    expect(actorSectorFor("cajera", "mostrador")).toEqual({ ok: true, sector: "mostrador" });
    expect(actorSectorFor("encargada_delivery", "delivery")).toEqual({ ok: true, sector: "delivery" });
  });
  it("staff at a station of the other kind (unsupported combination) cannot act", () => {
    expect(actorSectorFor("cajera", "delivery")).toEqual({ ok: false, code: "WRONG_SECTOR" });
    expect(actorSectorFor("encargada_delivery", "mostrador")).toEqual({ ok: false, code: "WRONG_SECTOR" });
  });
  it("staff without a station cannot act", () => {
    expect(actorSectorFor("cajera", null)).toEqual({ ok: false, code: "STATION_REQUIRED" });
    expect(actorSectorFor("encargada_delivery", null)).toEqual({ ok: false, code: "STATION_REQUIRED" });
  });
});

describe("decideTask", () => {
  const cases: [Sector, OrderTask, Fulfillment, boolean][] = [
    ["mostrador", "content", "delivery", true],
    ["delivery", "content", "delivery", false],
    ["mostrador", "content", "takeaway", true],
    ["delivery", "content", "takeaway", false],
    ["mostrador", "cancel", "delivery", true],
    ["delivery", "cancel", "delivery", true],
    ["delivery", "cancel", "takeaway", false],
    ["mostrador", "logistics", "delivery", false],
    ["delivery", "logistics", "delivery", true],
    ["mostrador", "logistics", "takeaway", true],
    ["delivery", "logistics", "takeaway", false],
  ];
  it.each(cases)("%s doing %s on %s -> ok=%s", (actor, task, f, ok) => {
    expect(decideTask(actor, task, f).ok).toBe(ok);
  });
  it("managers (null) may do every task", () => {
    for (const t of ["content", "cancel", "logistics"] as const) expect(decideTask(null, t, "delivery")).toEqual({ ok: true });
  });
  it("refusal carries WRONG_SECTOR_MESSAGE", () => {
    expect(decideTask("delivery", "content", "delivery")).toEqual({ ok: false, code: "WRONG_SECTOR", message: WRONG_SECTOR_MESSAGE });
  });
});

describe("stationAllowedForRole", () => {
  it("admin may sit anywhere; the cashier at Mostrador, the delivery manager at Delivery", () => {
    expect(stationAllowedForRole("admin", "mostrador")).toBe(true);
    expect(stationAllowedForRole("admin", "delivery")).toBe(true);
    expect(stationAllowedForRole("cajera", "mostrador")).toBe(true);
    expect(stationAllowedForRole("cajera", "delivery")).toBe(false);
    expect(stationAllowedForRole("encargada_delivery", "delivery")).toBe(true);
    expect(stationAllowedForRole("encargada_delivery", "mostrador")).toBe(false);
  });
});

describe("cocina role", () => {
  it("is not exempt anywhere (actorSectorFor demands a station) and has no station", () => {
    expect(actorSectorFor("cocina", null)).toEqual({ ok: false, code: "STATION_REQUIRED" });
    expect(stationAllowedForRole("cocina", "mostrador")).toBe(false);
    expect(stationAllowedForRole("cocina", "delivery")).toBe(false);
  });
});

describe("encargado (manager, exempt like admin)", () => {
  it("is exempt from the sector rule, with or without a station", () => {
    expect(actorSectorFor("encargado", null)).toEqual({ ok: true, sector: null });
    expect(actorSectorFor("encargado", "delivery")).toEqual({ ok: true, sector: null });
    expect(stationAllowedForRole("encargado", "mostrador")).toBe(true);
    expect(stationAllowedForRole("encargado", "delivery")).toBe(true);
  });
  it("approves / cancels / dispatches any sector (null actor passes decideTask)", () => {
    const actor = actorSectorFor("encargado", null);
    expect(actor.ok && decideTask(actor.sector, "logistics", "delivery")).toEqual({ ok: true });
    expect(actor.ok && decideTask(actor.sector, "logistics", "takeaway")).toEqual({ ok: true });
  });
  it("the cashier stays restricted", () => {
    const actor = actorSectorFor("cajera", "mostrador");
    expect(actor.ok && decideTask(actor.sector, "logistics", "delivery")).toMatchObject({ ok: false, code: "WRONG_SECTOR" });
  });
});
