import { formatARS } from "@/domain/money";

/** Customer-facing copy about the envío (it depends on the zone; the cashier confirms it when approving). */

/** The envío row of the customer's summary. */
export function customerFeeValue(deliveryFee: number, deliveryFeeSet: boolean): string {
  if (!deliveryFeeSet) return "A confirmar según la zona";
  return deliveryFee === 0 ? "Gratis" : formatARS(deliveryFee);
}

/**
 * The line under the payment instructions: a transfer covers the products and the envío is paid in cash to the
 * cadet; a cash total shown before the envío was confirmed still lacks it. Null when there is nothing to add.
 */
export function customerFeeNote(o: {
  paymentMethod: "cash" | "transfer";
  fulfillment: "delivery" | "takeaway";
  deliveryFee: number;
  deliveryFeeSet: boolean;
}): string | null {
  if (o.fulfillment !== "delivery") return null;
  if (o.paymentMethod === "cash") return o.deliveryFeeSet ? null : "Más el envío, a confirmar según la zona.";
  if (!o.deliveryFeeSet) return "El envío se paga en efectivo al repartidor.";
  return o.deliveryFee > 0 ? `El envío (${formatARS(o.deliveryFee)}) se paga en efectivo al repartidor.` : null;
}
