import { formatARS } from "@/domain/money";

/** Customer-facing copy about the envío (it depends on the zone; the cashier confirms it when approving). */

/** The envío row of the customer's summary. */
export function customerFeeValue(deliveryFee: number, deliveryFeeSet: boolean): string {
  if (!deliveryFeeSet) return "A confirmar según la zona";
  return deliveryFee === 0 ? "Gratis" : formatARS(deliveryFee);
}

export type FeeNote = { title: string | null; text: string };

export const FEE_TO_CADET_TITLE = "El envío se le paga al repartidor";
/** What a transfer customer reads about the envío: it is the cadet's and is paid on arrival, in cash or by transfer. */
export function feeToCadetText(fee: number | null): string {
  const what = fee === null ? "el envío" : `el envío (${formatARS(fee)})`;
  return `Cuando llegue tu pedido, pagale ${what} al repartidor, en efectivo o por transferencia.${fee === null ? " El precio depende de tu zona." : ""}`;
}

/**
 * The notice under the payment instructions: a transfer covers only the products and the envío is paid to the cadet
 * (in cash or by transfer) on arrival; a cash total shown before the envío was confirmed still lacks it. Null when
 * there is nothing to add.
 */
export function customerFeeNote(o: {
  paymentMethod: "cash" | "transfer";
  fulfillment: "delivery" | "takeaway";
  deliveryFee: number;
  deliveryFeeSet: boolean;
}): FeeNote | null {
  if (o.fulfillment !== "delivery") return null;
  if (o.paymentMethod === "cash") return o.deliveryFeeSet ? null : { title: null, text: "Más el envío, a confirmar según la zona." };
  if (!o.deliveryFeeSet) return { title: FEE_TO_CADET_TITLE, text: feeToCadetText(null) };
  return o.deliveryFee > 0 ? { title: FEE_TO_CADET_TITLE, text: feeToCadetText(o.deliveryFee) } : null;
}
