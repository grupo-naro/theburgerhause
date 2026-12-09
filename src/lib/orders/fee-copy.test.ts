import { describe, expect, it } from "vitest";
import { customerFeeNote, customerFeeValue } from "./fee-copy";

const o = (over: Partial<Parameters<typeof customerFeeNote>[0]> = {}) => ({
  paymentMethod: "transfer" as "cash" | "transfer",
  fulfillment: "delivery" as "delivery" | "takeaway",
  deliveryFee: 0,
  deliveryFeeSet: false,
  ...over,
});

describe("customerFeeValue", () => {
  it("what the summary shows in the envío row", () => {
    expect(customerFeeValue(0, false)).toBe("A confirmar según la zona");
    expect(customerFeeValue(0, true)).toBe("Gratis");
    expect(customerFeeValue(50_000, true)).toBe("$ 500");
  });
});

describe("customerFeeNote", () => {
  it("transfer: the envío is paid in cash to the cadet", () => {
    expect(customerFeeNote(o())).toBe("El envío se paga en efectivo al repartidor.");
    expect(customerFeeNote(o({ deliveryFee: 50_000, deliveryFeeSet: true }))).toBe("El envío ($ 500) se paga en efectivo al repartidor.");
    expect(customerFeeNote(o({ deliveryFee: 0, deliveryFeeSet: true }))).toBeNull();
  });
  it("cash: before the cashier confirms it the total still lacks the envío", () => {
    expect(customerFeeNote(o({ paymentMethod: "cash" }))).toBe("Más el envío, a confirmar según la zona.");
    expect(customerFeeNote(o({ paymentMethod: "cash", deliveryFee: 50_000, deliveryFeeSet: true }))).toBeNull();
  });
  it("takeaway: nothing", () => {
    expect(customerFeeNote(o({ fulfillment: "takeaway", deliveryFeeSet: true }))).toBeNull();
  });
});
