/**
 * Which tickets a station prints for an order. Pure: no db, no next/*.
 * An approved order / counter sale prints only the CUSTOMER ticket: it goes to the kitchen first and then into the bag
 * (no separate kitchen comanda, to save paper). Web delivery orders add the delivery (dispatch) ticket; the counter
 * approves them and Delivery stations never print. The agent prints by job id, so the order is customer -> delivery.
 * The kitchen comanda stays available as an explicit reprint.
 */

/** `additional` = the kitchen comanda of one add-on; only enqueued by enqueueAddonPrintJobs, never part of a reprint selection. */
export type PrintKind = "kitchen" | "delivery" | "customer" | "additional";
/** Reprint selection. "both" = customer + delivery (what an approval prints); the kitchen comanda is its own option. */
export type PrintWhich = Exclude<PrintKind, "additional"> | "both";
type OrderShape = { channel: "web" | "counter"; fulfillment: "delivery" | "takeaway" };

/** Only web delivery orders have a delivery (dispatch) ticket: they carry an address and travel with a cadet. */
export function hasDeliveryTicket(order: OrderShape): boolean {
  return order.channel === "web" && order.fulfillment === "delivery";
}

export function defaultPrintKinds(order: OrderShape): PrintKind[] {
  return hasDeliveryTicket(order) ? ["customer", "delivery"] : ["customer"];
}

/** Delivery stations have no printer: whoever tries to print from one gets this. */
export const DELIVERY_STATION_NO_PRINT_MESSAGE = "Esta PC de Delivery no imprime: hacelo desde una PC de Mostrador.";

/** Reprint selection; null = the order has no such ticket ("delivery" asked for a non-delivery order). */
export function resolvePrintKinds(which: PrintWhich, order: OrderShape): PrintKind[] | null {
  if (which === "both") return defaultPrintKinds(order);
  if (which === "kitchen") return ["kitchen"];
  if (which === "delivery") return hasDeliveryTicket(order) ? ["delivery"] : null;
  return ["customer"];
}
