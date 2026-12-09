import type { Db } from "@/db/client";
import { getSettings, type Settings } from "./index";

/**
 * The ONLY settings the public checkout page may see. Everything else (store name, accepting_orders,
 * future keys) stays out of the serialized props on purpose. No envío: it depends on the zone and the cashier
 * confirms it.
 */
export type CheckoutInfo = Pick<
  Settings,
  "bankAlias" | "bankCbu" | "storeAddress" | "openingHoursText"
>;

export function toCheckoutInfo(s: Settings): CheckoutInfo {
  return {
    bankAlias: s.bankAlias,
    bankCbu: s.bankCbu,
    storeAddress: s.storeAddress,
    openingHoursText: s.openingHoursText,
  };
}

/** Uncached loader (the cached wrapper `getCheckoutInfo` lives in lib/menu/queries.ts). */
export async function loadCheckoutInfo(db: Db): Promise<CheckoutInfo> {
  return toCheckoutInfo(await getSettings(db));
}
