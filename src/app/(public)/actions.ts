"use server";

import { getDb } from "@/db/client";
import { getAcceptingOrders, getClosedMessage } from "@/lib/settings";

/**
 * The REAL "are we taking orders?" check for the storefront (the client flag from the closed
 * notice is optimistic UI only). Public (no auth), strongly consistent: reads the DB, never a cache.
 * Task 4.3 enforces the same rule again when the order is created.
 * When closed it also carries the message the admin wrote in Ajustes (public text, shown on the storefront anyway).
 */
export async function checkOrdersOpen(): Promise<{ open: true } | { open: false; message: string }> {
  const db = getDb();
  if (await getAcceptingOrders(db)) return { open: true };
  return { open: false, message: await getClosedMessage(db) };
}
