import { describe, expect, it } from "vitest";
import { feeLabel } from "./delivery-fee-field";

describe("feeLabel", () => {
  it("says what the delivery manager sees", () => {
    expect(feeLabel(0, false)).toBe("Envío: a confirmar");
    expect(feeLabel(0, true)).toBe("Envío: sin cargo");
    expect(feeLabel(50_000, true)).toBe("Envío: $ 500");
  });
});
