import { describe, expect, it } from "vitest";
import { defaultPrintKinds, hasDeliveryTicket, resolvePrintKinds } from "./print-kinds";

const web = (fulfillment: "delivery" | "takeaway") => ({ channel: "web" as const, fulfillment });
const counter = { channel: "counter" as const, fulfillment: "takeaway" as const };

describe("defaultPrintKinds (what an approval/sale prints at the counter)", () => {
  it("web delivery order: the customer ticket (it goes through the kitchen) then the delivery ticket; no kitchen comanda", () => {
    expect(defaultPrintKinds(web("delivery"))).toEqual(["customer", "delivery"]);
  });
  it("takeaway and counter orders: only the customer ticket", () => {
    expect(defaultPrintKinds(web("takeaway"))).toEqual(["customer"]);
    expect(defaultPrintKinds(counter)).toEqual(["customer"]);
  });
});

describe("hasDeliveryTicket", () => {
  it("only web delivery orders", () => {
    expect(hasDeliveryTicket(web("delivery"))).toBe(true);
    expect(hasDeliveryTicket(web("takeaway"))).toBe(false);
    expect(hasDeliveryTicket(counter)).toBe(false);
  });
});

describe("resolvePrintKinds (reprint)", () => {
  it("customer is always available; delivery only for delivery orders", () => {
    expect(resolvePrintKinds("customer", web("takeaway"))).toEqual(["customer"]);
    expect(resolvePrintKinds("delivery", web("delivery"))).toEqual(["delivery"]);
    expect(resolvePrintKinds("delivery", web("takeaway"))).toBeNull();
  });
  it("both = customer + delivery (the same as an approval prints)", () => {
    expect(resolvePrintKinds("both", web("delivery"))).toEqual(["customer", "delivery"]);
    expect(resolvePrintKinds("both", web("takeaway"))).toEqual(["customer"]);
    expect(resolvePrintKinds("both", counter)).toEqual(["customer"]);
  });
  it("kitchen is its own explicit option, for any order", () => {
    for (const order of [web("delivery"), web("takeaway"), counter]) {
      expect(resolvePrintKinds("kitchen", order)).toEqual(["kitchen"]);
    }
  });
});
