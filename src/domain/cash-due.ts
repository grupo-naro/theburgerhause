import { assertCents } from "@/domain/money";

export type CashDueOrder = {
  fulfillment: "delivery" | "takeaway";
  paymentMethod: "cash" | "transfer";
  paymentStatus: "pending" | "paid";
  total: number;
  deliveryFee: number;
};

/**
 * Centavos to collect in cash for ONE order: a cash order still to pay -> its whole total (products + envío);
 * a transfer delivery order -> only its envío (the transfer covers the products; the cadet collects the envío in
 * cash); anything else -> 0. Only meaningful before delivery: after it the money is settled.
 */
export function cashDue(o: CashDueOrder): number {
  assertCents(o.total);
  assertCents(o.deliveryFee);
  if (o.paymentMethod === "cash") return o.paymentStatus === "pending" ? o.total : 0;
  return o.fulfillment === "delivery" ? o.deliveryFee : 0;
}
