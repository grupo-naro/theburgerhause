import { describe, expect, it } from "vitest";
import { formatARS } from "@/domain/money";
import { cashDue, cashToCollect, cashToStore, cashToStoreOf, feeCashLabel, needsCollection } from "./cash";

const o = (paymentMethod: "cash" | "transfer", paymentStatus: "pending" | "paid", total: number, deliveryFee = 0) => ({
  fulfillment: "delivery" as "delivery" | "takeaway",
  paymentMethod,
  paymentStatus,
  total,
  deliveryFee,
});

describe("cashDue", () => {
  it("a cash order still to pay: the whole total (products + envío)", () => {
    expect(cashDue(o("cash", "pending", 2_850_000, 150_000))).toBe(2_850_000);
  });
  it("a transfer delivery order: only the envío, collected in cash by the cadet", () => {
    expect(cashDue(o("transfer", "paid", 900_000, 50_000))).toBe(50_000);
    expect(cashDue(o("transfer", "pending", 900_000, 50_000))).toBe(50_000);
  });
  it("a transfer delivery order with a free envío: nothing", () => {
    expect(cashDue(o("transfer", "paid", 900_000, 0))).toBe(0);
  });
  it("cash already paid: nothing", () => {
    expect(cashDue(o("cash", "paid", 900_000, 50_000))).toBe(0);
  });
  it("takeaway: the cash total when pending, nothing for a transfer", () => {
    expect(cashDue({ ...o("transfer", "paid", 900_000), fulfillment: "takeaway" })).toBe(0);
    expect(cashDue({ ...o("cash", "pending", 900_000), fulfillment: "takeaway" })).toBe(900_000);
  });
  it("rejects non-integer money", () => {
    expect(() => cashDue(o("transfer", "paid", 100, 10.5))).toThrow();
  });
});

describe("cashToStore", () => {
  it("a cash order still to pay: the products only; the envío stays with the cadet", () => {
    expect(cashToStore(o("cash", "pending", 2_850_000, 150_000))).toBe(2_700_000);
    expect(cashToStore(o("cash", "pending", 900_000, 0))).toBe(900_000);
  });
  it("a transfer order: nothing (the transfer paid the products, the envío is the cadet's)", () => {
    expect(cashToStore(o("transfer", "paid", 900_000, 50_000))).toBe(0);
  });
  it("cash already paid: nothing", () => {
    expect(cashToStore(o("cash", "paid", 900_000, 50_000))).toBe(0);
  });
  it("is never negative (an envío above the total is inconsistent data, not a debt)", () => {
    expect(cashToStore(o("cash", "pending", 100, 200))).toBe(0);
  });
  it("rejects non-integer money", () => {
    expect(() => cashToStore(o("cash", "pending", 100.5, 0))).toThrow();
  });
});

describe("cashToStoreOf", () => {
  it("sums what the cadet hands in for these orders", () => {
    expect(cashToStoreOf([o("cash", "pending", 600_000, 100_000), o("transfer", "paid", 500_000, 100_000), o("cash", "pending", 300_000)])).toBe(800_000);
  });
});

describe("cashToCollect", () => {
  it("is 0 for an empty selection", () => expect(cashToCollect([])).toBe(0));
  it("sums only cash + pending", () => {
    expect(cashToCollect([o("cash", "pending", 250_000), o("transfer", "paid", 900_000), o("cash", "pending", 125_050)])).toBe(375_050);
  });
  it("ignores cash already paid and transfers still pending", () => {
    expect(cashToCollect([o("cash", "paid", 100), o("transfer", "pending", 200)])).toBe(0);
  });
  it("adds the envío of transfer orders to the cash ones", () => {
    expect(cashToCollect([o("cash", "pending", 1000), o("transfer", "paid", 9000, 500)])).toBe(1500);
  });
  it("keeps centavos exact (no float drift)", () => {
    expect(cashToCollect([o("cash", "pending", 10), o("cash", "pending", 20)])).toBe(30);
    expect(cashToCollect(Array.from({ length: 10 }, () => o("cash", "pending", 10)))).toBe(100);
  });
  it("rejects non-integer money", () => {
    expect(() => cashToCollect([o("cash", "pending", 10.5)])).toThrow();
  });
});

describe("needsCollection", () => {
  it("only takeaway + cash + pending is collected at the counter", () => {
    expect(needsCollection({ ...o("cash", "pending", 1), fulfillment: "takeaway" })).toBe(true);
    expect(needsCollection({ ...o("cash", "paid", 1), fulfillment: "takeaway" })).toBe(false);
    expect(needsCollection({ ...o("transfer", "paid", 1), fulfillment: "takeaway" })).toBe(false);
    expect(needsCollection({ ...o("cash", "pending", 1), fulfillment: "delivery" })).toBe(false);
    expect(needsCollection({ ...o("cash", "pending", 0), fulfillment: "takeaway" })).toBe(false); // nothing to charge
  });
});

describe("feeCashLabel", () => {
  it("a transfer delivery order with an envío: the cadet collects it in cash", () => {
    expect(feeCashLabel(o("transfer", "paid", 900_000, 50_000))).toBe(`Cobrar envío ${formatARS(50_000)}`);
  });
  it("nothing for cash orders (their total already says it), free envíos or takeaway", () => {
    expect(feeCashLabel(o("cash", "pending", 900_000, 50_000))).toBeNull();
    expect(feeCashLabel(o("transfer", "paid", 900_000, 0))).toBeNull();
    expect(feeCashLabel({ ...o("transfer", "paid", 900_000, 0), fulfillment: "takeaway" })).toBeNull();
  });
});
