import { describe, expect, it } from "vitest";
import { formatARS } from "@/domain/money";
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
  it("transfer: a notice that the envío is paid to the cadet on arrival, in cash or by transfer", () => {
    expect(customerFeeNote(o())).toEqual({
      title: "El envío se le paga al repartidor",
      text: "Cuando llegue tu pedido, pagale el envío al repartidor, en efectivo o por transferencia. El precio depende de tu zona.",
    });
    expect(customerFeeNote(o({ deliveryFee: 50_000, deliveryFeeSet: true }))).toEqual({
      title: "El envío se le paga al repartidor",
      text: `Cuando llegue tu pedido, pagale el envío (${formatARS(50_000)}) al repartidor, en efectivo o por transferencia.`,
    });
    expect(customerFeeNote(o({ deliveryFee: 0, deliveryFeeSet: true }))).toBeNull();
  });
  it("nothing says the envío is paid only in cash", () => {
    expect(customerFeeNote(o())?.text).not.toMatch(/solo en efectivo|se paga en efectivo/);
  });
  it("cash: before the cashier confirms it the total still lacks the envío", () => {
    expect(customerFeeNote(o({ paymentMethod: "cash" }))).toEqual({ title: null, text: "Más el envío, a confirmar según la zona." });
    expect(customerFeeNote(o({ paymentMethod: "cash", deliveryFee: 50_000, deliveryFeeSet: true }))).toBeNull();
  });
  it("takeaway: nothing", () => {
    expect(customerFeeNote(o({ fulfillment: "takeaway", deliveryFeeSet: true }))).toBeNull();
  });
});
