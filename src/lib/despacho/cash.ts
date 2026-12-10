import { cashDue, cashToStore, type CashDueOrder } from "@/domain/cash-due";
import { formatARS } from "@/domain/money";

export { cashDue, cashToStore, type CashDueOrder };

type Payable = { paymentMethod: "cash" | "transfer"; paymentStatus: "pending" | "paid"; total: number };

/** Centavos the cadet must collect for these orders: the sum of `cashDue`. Integer-cent sums only. */
export function cashToCollect(orders: ReadonlyArray<CashDueOrder>): number {
  let sum = 0;
  for (const o of orders) sum += cashDue(o);
  return sum;
}

/** Centavos the cadet hands in to the store for these orders: the sum of `cashToStore` (the envíos are the cadet's). */
export function cashToStoreOf(orders: ReadonlyArray<CashDueOrder>): number {
  let sum = 0;
  for (const o of orders) sum += cashToStore(o);
  return sum;
}

/** A takeaway order paid in cash (and worth more than $0) must be charged at the counter before it is handed over. */
export function needsCollection(o: Payable & { fulfillment: "delivery" | "takeaway" }): boolean {
  return o.fulfillment === "takeaway" && o.paymentMethod === "cash" && o.paymentStatus === "pending" && o.total > 0;
}

/** Chip text when the cadet collects only the envío of a transfer order in cash ("Envío en efectivo $ 500"); else null. */
export function feeCashLabel(o: CashDueOrder): string | null {
  if (o.paymentMethod !== "transfer") return null;
  const due = cashDue(o);
  return due > 0 ? `Envío en efectivo ${formatARS(due)}` : null;
}
