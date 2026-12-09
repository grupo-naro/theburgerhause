import { orderTotals, type UnitInput } from "@/domain/pricing";
import { unitInputFor, type MenuIndex } from "@/lib/cart/pricing";
import type { CartLine } from "@/lib/cart/types";
import type { Fulfillment } from "./form";

/** `feePending`: a delivery order's envío depends on the zone; the cashier confirms it, so it is not in `total`. */
export type CheckoutPreview = { subtotal: number; total: number; feePending: boolean };

/**
 * PREVIEW of what the order will cost (the server recomputes from the DB): domain `orderTotals` over
 * the cart units. The envío is never added here (it is confirmed by zone). Never throws (an empty cart is 0).
 */
export function checkoutPreview(lines: readonly CartLine[], index: MenuIndex, fulfillment: Fulfillment): CheckoutPreview {
  const feePending = fulfillment === "delivery";
  const units = lines.flatMap((l): UnitInput[] => {
    const input = unitInputFor(l, index);
    return input ? [input] : [];
  });
  if (units.length === 0) return { subtotal: 0, total: 0, feePending };
  const { subtotal } = orderTotals(units, 0);
  return { subtotal, total: subtotal, feePending };
}
