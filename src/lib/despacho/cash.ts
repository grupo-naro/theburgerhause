import { cashDue, type CashDueOrder } from "@/domain/cash-due";

export { cashDue, type CashDueOrder };

type Payable = { paymentMethod: "cash" | "transfer"; paymentStatus: "pending" | "paid"; total: number };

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
