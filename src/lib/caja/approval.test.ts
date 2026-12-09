import { describe, expect, it } from "vitest";
import { approvalState, FEE_HINT, parseFeePesos } from "./approval";

describe("approvalState", () => {
  it("transfer needs the verification checkbox", () => {
    expect(approvalState({ paymentMethod: "transfer", verified: false, busy: false })).toMatchObject({
      enabled: false,
      label: "Aprobar y pagado",
      hint: "Tildá la verificación del pago para aprobar",
    });
    expect(approvalState({ paymentMethod: "transfer", verified: true, busy: false })).toMatchObject({
      enabled: true,
      label: "Aprobar y pagado",
      hint: null,
    });
  });
  it("cash needs nothing and explains the pending collection", () => {
    expect(approvalState({ paymentMethod: "cash", verified: false, busy: false })).toMatchObject({
      enabled: true,
      label: "Aprobar",
      hint: "El cobro queda pendiente (lo cobra el cadete / en el local)",
    });
  });
  it("busy disables everything", () => {
    expect(approvalState({ paymentMethod: "cash", verified: false, busy: true }).enabled).toBe(false);
    expect(approvalState({ paymentMethod: "transfer", verified: true, busy: true }).enabled).toBe(false);
  });
});

describe("approvalState: the envío of a delivery order", () => {
  it("without a valid envío nothing can be approved, and that hint comes first", () => {
    for (const paymentMethod of ["cash", "transfer"] as const) {
      expect(approvalState({ paymentMethod, verified: true, busy: false, needsFee: true, feeValid: false })).toMatchObject({
        enabled: false,
        hint: FEE_HINT,
      });
    }
    expect(FEE_HINT).toBe("Cargá el precio del envío para aprobar");
  });
  it("with a valid envío the usual payment rule applies", () => {
    expect(approvalState({ paymentMethod: "transfer", verified: false, busy: false, needsFee: true, feeValid: true })).toMatchObject({
      enabled: false,
      hint: "Tildá la verificación del pago para aprobar",
    });
    expect(approvalState({ paymentMethod: "cash", verified: false, busy: false, needsFee: true, feeValid: true }).enabled).toBe(true);
  });
});

describe("parseFeePesos", () => {
  it.each([
    ["500", 50_000],
    [" 0 ", 0],
    ["1000000", 100_000_000],
  ] as const)("%j -> %d cents", (text, cents) => expect(parseFeePesos(text)).toBe(cents));
  it.each(["", "   ", "5.5", "5,5", "-1", "1000001", "abc", "1e3"])("%j is not a valid envío", (text) => expect(parseFeePesos(text)).toBeNull());
});
