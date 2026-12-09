"use server";

import { redirect } from "next/navigation";
import { z } from "@/lib/zod";
import { getDb } from "@/db/client";
import { invalidateMenu } from "@/lib/menu/cache";
import { requireRole } from "@/lib/auth/require-role";
import { AuthError, type AuthSession } from "@/lib/auth/roles";
import { actorRefusal, actorSectorFor, type Sector } from "@/lib/orders/sector";
import { approveOrder, DELIVERY_FEE_MAX, type ApproveOrderData } from "@/lib/orders/approve-order";
import { pgErrorCode } from "@/lib/orders/create-order";
import { rejectOrder, type RejectOrderData } from "@/lib/orders/reject-order";
import { reprintOrder, type ReprintOrderData } from "@/lib/orders/reprint";
import type { OrderFailureCode } from "@/lib/orders/transition";

/**
 * Cashier Server Actions: thin wrappers. They are PUBLIC endpoints, so each one:
 *  1. authorizes first (`requireRole`), 2. re-validates the client payload with zod
 *  (unknown keys are stripped: `userId`/`stationId` can only come from the verified session),
 *  3. calls the core and returns a serializable result. Expected failures are returned, never
 *  thrown; unexpected ones become a fixed generic message. Staff pages are dynamic and the SSE
 *  event drives the refresh; only the cached menu is invalidated, when a drink's stock pause flips.
 */

export type ActionResult<T = undefined> =
  | { ok: true; data: T }
  | { ok: false; code: OrderFailureCode | "FORBIDDEN"; message: string };

const GENERIC_ERROR = "No se pudo completar la acción. Probá de nuevo.";
const FORBIDDEN_MESSAGE = "No tenés permisos para realizar esta acción.";
const INVALID_REQUEST = "Solicitud inválida";

const orderId = z.number().int().positive().max(2_147_483_647);
/** `expectedTotal`: the total (cents) shown on the card; the core refuses the approval if the order changed since. */
const approveSchema = z.object({
  orderId,
  paymentVerified: z.boolean(),
  expectedTotal: z.number().int().nonnegative().max(2_147_483_647),
  deliveryFee: z.number().int().min(0).max(DELIVERY_FEE_MAX).optional(),
});
const rejectSchema = z.object({ orderId, reason: z.string() });
const reprintSchema = z.object({ orderId, which: z.enum(["kitchen", "customer", "delivery", "both"]) });

type Authorized = { session: AuthSession; sector: Sector | null } | { result: ActionResult<never> };


/** UNAUTHENTICATED -> /login; FORBIDDEN -> generic error result. */
async function authorize(): Promise<Authorized> {
  try {
    const session = await requireRole("cajera", "encargada_delivery", "admin", "encargado");
    // Sector rule, server side: each action is checked by task (content / cancel / logistics) against the actor's station sector (admin exempt).
    const actor = actorSectorFor(session.user.role, session.stationKind);
    return actor.ok ? { session, sector: actor.sector } : { result: actorRefusal(actor.code) };
  } catch (e) {
    if (e instanceof AuthError) {
      if (e.code === "UNAUTHENTICATED") redirect("/login");
      return { result: { ok: false, code: "FORBIDDEN", message: FORBIDDEN_MESSAGE } };
    }
    throw e;
  }
}

const invalid = (): ActionResult<never> => ({ ok: false, code: "VALIDATION", message: INVALID_REQUEST });

/** Runs a core call; anything it throws is logged as a fixed string + pg code only. */
async function run<T>(
  core: () => Promise<{ ok: true; data: T } | { ok: false; code: OrderFailureCode; message: string }>,
): Promise<ActionResult<T>> {
  try {
    const r = await core();
    return r.ok ? { ok: true, data: r.data } : { ok: false, code: r.code, message: r.message };
  } catch (e) {
    console.error("[caja] action failed", pgErrorCode(e) ?? "");
    return { ok: false, code: "UNEXPECTED", message: GENERIC_ERROR };
  }
}

export async function approveOrderAction(
  input: unknown,
): Promise<ActionResult<ApproveOrderData>> {
  const auth = await authorize();
  if ("result" in auth) return auth.result;
  const parsed = approveSchema.safeParse(input);
  if (!parsed.success) return invalid();
  const { session, sector } = auth;
  return run(() =>
    approveOrder(getDb(), {
      sector,
      orderId: parsed.data.orderId,
      userId: session.user.id,
      stationId: session.stationId,
      paymentVerified: parsed.data.paymentVerified,
      expectedTotal: parsed.data.expectedTotal,
      deliveryFee: parsed.data.deliveryFee,
    }),
  );
}

export async function rejectOrderAction(
  input: unknown,
): Promise<ActionResult<RejectOrderData>> {
  const auth = await authorize();
  if ("result" in auth) return auth.result;
  const parsed = rejectSchema.safeParse(input);
  if (!parsed.success) return invalid();
  const { session, sector } = auth;
  return run(async () => {
    const r = await rejectOrder(getDb(), { sector, orderId: parsed.data.orderId, userId: session.user.id, reason: parsed.data.reason });
    // Returning the drinks lifted a stock pause: the (cached) menu shows the drink again.
    if (r.ok && r.data.menuChanged) invalidateMenu();
    return r;
  });
}

export async function reprintOrderAction(
  input: unknown,
): Promise<ActionResult<ReprintOrderData>> {
  const auth = await authorize();
  if ("result" in auth) return auth.result;
  const parsed = reprintSchema.safeParse(input);
  if (!parsed.success) return invalid();
  const { session, sector } = auth;
  return run(() =>
    reprintOrder(getDb(), {
      sector,
      orderId: parsed.data.orderId,
      userId: session.user.id,
      stationId: session.stationId,
      which: parsed.data.which,
    }),
  );
}
