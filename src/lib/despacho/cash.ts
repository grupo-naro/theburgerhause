import { assertCents } from "@/domain/money";

type Payable = { paymentMethod: "cash" | "transfer"; paymentStatus: "pending" | "paid"; total: number };

export type CashDueOrder = Payable & { fulfillment: "delivery" | "takeaway"; deliveryFee: number };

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

/** Centavos the cadet must collect for these orders: the sum of `cashDue`. Integer-cent sums only. */
export function cashToCollect(orders: ReadonlyArray<CashDueOrder>): number {
  let sum = 0;
  for (const o of orders) sum += cashDue(o);
  return sum;
}

/** A takeaway order paid in cash (and worth more than $0) must be charged at the counter before it is handed over. */
export function needsCollection(o: Payable & { fulfillment: "delivery" | "takeaway" }): boolean {
  return o.fulfillment === "takeaway" && o.paymentMethod === "cash" && o.paymentStatus === "pending" && o.total > 0;
}
