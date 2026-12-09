export type ApprovalState = {
  enabled: boolean;
  label: string;
  /** Visible explanation under the button (why it is disabled / what happens). */
  hint: string | null;
};

export const TRANSFER_HINT = "Tildá la verificación del pago para aprobar";
export const CASH_HINT = "El cobro queda pendiente (lo cobra el cadete / en el local)";
export const FEE_HINT = "Cargá el precio del envío para aprobar";

/** Highest envío a cashier can type, in whole pesos (cents max = DELIVERY_FEE_MAX in approve-order). */
export const FEE_PESOS_MAX = 1_000_000;

/** The envío typed by the cashier, whole pesos (digits only, 0 … 1.000.000) -> cents; anything else -> null. */
export function parseFeePesos(text: string): number | null {
  const t = text.trim();
  if (!/^\d{1,7}$/.test(t)) return null;
  const pesos = Number(t);
  return pesos <= FEE_PESOS_MAX ? pesos * 100 : null;
}

/**
 * A delivery order needs a valid envío first (`needsFee`); then transfer needs the "verifiqué la acreditación"
 * tick and cash does not. A busy card never fires.
 */
export function approvalState(args: {
  paymentMethod: "cash" | "transfer";
  verified: boolean;
  busy: boolean;
  needsFee?: boolean;
  feeValid?: boolean;
}): ApprovalState {
  if (args.needsFee && !args.feeValid) {
    return { enabled: false, label: args.paymentMethod === "transfer" ? "Aprobar y pagado" : "Aprobar", hint: FEE_HINT };
  }
  if (args.paymentMethod === "transfer") {
    return {
      enabled: args.verified && !args.busy,
      label: "Aprobar y pagado",
      hint: args.verified ? null : TRANSFER_HINT,
    };
  }
  return { enabled: !args.busy, label: "Aprobar", hint: CASH_HINT };
}
