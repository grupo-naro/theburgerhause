import { eq, inArray } from "drizzle-orm";
import type { Db, DbTransaction } from "@/db/client";
import * as s from "@/db/schema";
import { canTransition, type Fulfillment, type OrderStatus } from "@/domain/order-status";
import { cashToStore } from "@/domain/cash-due";
import { formatARS } from "@/domain/money";
import { cashToCollect as cashToCollectOf, cashToStoreOf } from "@/lib/despacho/cash";
import { cancelPendingAddons } from "./addons";
import { pgErrorCode } from "./create-order";
import {
  assignCadetInputSchema,
  markDeliveredInputSchema,
  orderIdInputSchema,
  returnToDispatchInputSchema,
} from "./dispatch-schemas";
import { decideTask, type Sector } from "./sector";
import { transitionOrder, UNEXPECTED_MESSAGE, type OrderFailure } from "./transition";

/**
 * Dispatch operations (after the kitchen): ready, pickup, delivery, cadet assignment and
 * return to dispatch. No next/*. Every operation runs in ONE transaction, validates the state
 * INSIDE it under a row lock (never trusting the client's view) against the DOMAIN state
 * machine, and goes through the locked transition core (audit event + notification queued in
 * the transaction, delivered only on commit). `userId` is a trusted field filled from the session.
 */

export type DispatchFailureCode =
  | "NOT_FOUND"
  | "INVALID_TRANSITION"
  | "INVALID_STATE"
  | "VALIDATION"
  | "CADET_INACTIVE"
  | "CADET_NOT_FOUND"
  | "NOT_DELIVERY"
  | "WRONG_SECTOR"
  | "NO_PRINTER_STATION"
  /** Currently unused; kept for a possible "Deshacer Listo" action. Kitchen undo on an order that is already back in preparation (a second screen got there first). */
  | "ALREADY_IN_PREPARATION"
  | "UNEXPECTED";
export type DispatchFailureDetail = { orderId: number; orderNumber: number | null; reason: string };
export type DispatchFailure = {
  ok: false;
  code: DispatchFailureCode;
  message: string;
  /** One entry per offending order when an `assignCadet` batch is refused. */
  details?: DispatchFailureDetail[];
};
export type DispatchResult<T> = { ok: true; data: T } | DispatchFailure;
export type DispatchContext = { now?: Date };
/** Every operation takes the acting station's `sector` (null/undefined = admin, exempt): other sectors' orders are refused with WRONG_SECTOR before any write. */
export type SectorInput = { sector: Sector | null };

export type DispatchOrderData = {
  orderId: number;
  number: number;
  status: OrderStatus;
  paymentStatus: "pending" | "paid";
  /** markReady only: pending add-ons cancelled by the transition. */
  cancelledAddons?: number;
};

export const fail = (code: DispatchFailureCode, message: string, details?: DispatchFailureDetail[]): DispatchFailure =>
  details ? { ok: false, code, message, details } : { ok: false, code, message };
export const unexpected = (op: string, err: unknown): DispatchFailure => {
  console.error(`[dispatch] ${op} failed`, pgErrorCode(err) ?? "");
  return fail("UNEXPECTED", UNEXPECTED_MESSAGE);
};
export const fromTransition = (f: OrderFailure): DispatchFailure =>
  fail(f.code === "STATION_REQUIRED" ? "UNEXPECTED" : f.code, f.message);

export const STATE_LABEL: Record<OrderStatus, string> = {
  pendiente_aprobacion: "pendiente de aprobación",
  en_preparacion: "en preparación",
  listo_despacho: "listo para despacho",
  en_camino: "en camino",
  para_retirar: "listo para retirar",
  entregado: "entregado",
  cancelado: "cancelado",
};
const stateOf = (n: number, status: OrderStatus, action: string) =>
  `El pedido #${n} está ${STATE_LABEL[status]}; ${action}.`;

type LockedOrder = {
  id: number;
  number: number;
  status: OrderStatus;
  fulfillment: Fulfillment;
  paymentMethod: "cash" | "transfer";
  paymentStatus: "pending" | "paid";
  total: number;
  deliveryFee: number;
  cadetId: number | null;
};
const orderColumns = {
  id: s.orders.id,
  number: s.orders.number,
  status: s.orders.status,
  fulfillment: s.orders.fulfillment,
  paymentMethod: s.orders.paymentMethod,
  paymentStatus: s.orders.paymentStatus,
  total: s.orders.total,
  deliveryFee: s.orders.deliveryFee,
  cadetId: s.orders.cadetId,
};

async function lockOrder(tx: DbTransaction, orderId: number): Promise<LockedOrder | null> {
  const [row] = await tx.select(orderColumns).from(s.orders).where(eq(s.orders.id, orderId)).for("update");
  return row ?? null;
}

type Move = {
  op: string;
  to: OrderStatus;
  /** The only source state (the domain table also allows other sources for the same target). */
  from: OrderStatus | ((o: LockedOrder) => OrderStatus);
  /** Fulfillment rule checked BEFORE the state, for a message that explains the real reason. */
  pre?: (o: LockedOrder) => DispatchFailure | null;
  /** Message tail when the current state cannot make this move. */
  refusal: string;
  /** Extra per-order rule (fulfillment) on top of the domain table; returns a refusal message. */
  extra?: (o: LockedOrder) => DispatchFailure | null;
  note?: string;
  patch?: (o: LockedOrder) => Parameters<typeof transitionOrder>[1]["patch"];
  /** Runs in the same transaction right after the transition; its result is merged into the data. */
  after?: (tx: DbTransaction, o: LockedOrder) => Promise<Partial<DispatchOrderData>>;
};

/** Lock -> validate with the domain table -> transition core, all in one transaction. */
async function move(db: Db, orderId: number, userId: number, sector: Sector | null, m: Move): Promise<DispatchResult<DispatchOrderData>> {
  try {
    return await db.transaction(async (tx): Promise<DispatchResult<DispatchOrderData>> => {
      const o = await lockOrder(tx, orderId);
      if (!o) return fail("NOT_FOUND", "El pedido no existe");
      const sectorOk = decideTask(sector, "logistics", o.fulfillment);
      if (!sectorOk.ok) return fail("WRONG_SECTOR", sectorOk.message);
      const early = m.pre?.(o);
      if (early) return early;
      if (o.status !== (typeof m.from === "function" ? m.from(o) : m.from) || !canTransition(o.status, m.to, o.fulfillment)) return fail("INVALID_TRANSITION", stateOf(o.number, o.status, m.refusal));
      const refused = m.extra?.(o);
      if (refused) return refused;
      const moved = await transitionOrder(tx, { task: "logistics", sector, orderId, to: m.to, userId, note: m.note, patch: m.patch?.(o) });
      if (!moved.ok) return fromTransition(moved);
      const extraData = m.after ? await m.after(tx, o) : {};
      return {
        ok: true,
        data: { orderId, number: o.number, status: m.to, paymentStatus: moved.data.order.paymentStatus, ...extraData },
      };
    });
  } catch (err) {
    return unexpected(m.op, err);
  }
}

/** en_preparacion -> listo_despacho, web and counter orders alike. */
export async function markReady(db: Db, raw: { orderId: number; userId: number } & SectorInput): Promise<DispatchResult<DispatchOrderData>> {
  const input = orderIdInputSchema.safeParse(raw);
  if (!input.success) return fail("VALIDATION", "Solicitud inválida");
  return move(db, input.data.orderId, input.data.userId, raw.sector, {
    op: "markReady",
    from: "en_preparacion",
    to: "listo_despacho",
    refusal: "no se puede marcar como listo",
    // Add-ons still waiting for payment never reached the kitchen: they die with the order leaving preparation.
    after: async (tx, o) => ({
      cancelledAddons: await cancelPendingAddons(tx, o.id, input.data.userId, "Pedido marcado como listo sin confirmar el pago"),
    }),
  });
}

/** listo_despacho -> para_retirar, takeaway orders only (delivery goes out with a cadet). */
export async function markPickup(db: Db, raw: { orderId: number; userId: number } & SectorInput): Promise<DispatchResult<DispatchOrderData>> {
  const input = orderIdInputSchema.safeParse(raw);
  if (!input.success) return fail("VALIDATION", "Solicitud inválida");
  return move(db, input.data.orderId, input.data.userId, raw.sector, {
    op: "markPickup",
    from: "listo_despacho",
    to: "para_retirar",
    refusal: "no se puede pasar a retirar",
    pre: (o) =>
      o.fulfillment === "delivery"
        ? fail("INVALID_TRANSITION", `El pedido #${o.number} es de delivery: sale con un cadete, no se retira en el local.`)
        : null,
  });
}

/** Note stamped on the rendicion that `markDelivered` creates by itself. */
export const AUTO_SETTLEMENT_NOTE = "Rendición automática al entregar";

/**
 * para_retirar (takeaway) | en_camino (delivery) -> entregado, stamping `delivered_at`.
 * Payment rule: a takeaway order still `pending` (cash at pickup) REQUIRES `collected: true` and
 * becomes `paid` in the same update. A delivery cash order is settled in the same transaction
 * (the cadet is back with the money when staff marks it delivered): it becomes `paid` and gets
 * its own automatic rendicion record. Transfer deliveries are untouched.
 */
export async function markDelivered(
  db: Db,
  raw: { orderId: number; userId: number; collected?: boolean } & SectorInput,
  ctx: DispatchContext = {},
): Promise<DispatchResult<DispatchOrderData>> {
  const input = markDeliveredInputSchema.safeParse(raw);
  if (!input.success) return fail("VALIDATION", "Solicitud inválida");
  const { orderId, userId, collected } = input.data;
  const at = ctx.now ?? new Date();
  // A $0 order has nothing to collect: it is marked paid on delivery without a confirmation (and a cadet never owes $0:
  // a settlement needs amount > 0).
  const free = (o: LockedOrder) => o.total === 0 && o.paymentStatus === "pending";
  const collects = (o: LockedOrder) => o.fulfillment === "takeaway" && o.paymentStatus === "pending" && o.total > 0;
  const cadetCash = (o: LockedOrder) =>
    o.fulfillment === "delivery" && o.paymentMethod === "cash" && o.paymentStatus === "pending" && o.total > 0 && o.cadetId !== null;
  // What the cadet hands in to the store for this order: the products of a cash order (cashToStore). The envío is the
  // cadet's, so a transfer order leaves nothing to hand in.
  const settles = (o: LockedOrder) => o.fulfillment === "delivery" && o.cadetId !== null && cashToStore(o) > 0;
  return move(db, orderId, userId, raw.sector, {
    op: "markDelivered",
    // The domain table also allows para_retirar -> entregado for any order; a delivery order is
    // only delivered from en_camino and a takeaway one from para_retirar.
    from: (o) => (o.fulfillment === "delivery" ? "en_camino" : "para_retirar"),
    to: "entregado",
    refusal: "no se puede marcar como entregado",
    extra: (o) => {
      if (collects(o) && collected !== true) return fail("VALIDATION", `Confirmá que cobraste ${formatARS(o.total)}`);
      return null;
    },
    patch: (o) => ({ deliveredAt: at, ...(collects(o) || free(o) || cadetCash(o) ? { paymentStatus: "paid" as const } : {}) }),
    // No cadet row lock (settleCadet locks cadet -> orders, this path locks the order first): the unique
    // index on settlement_orders.order_id keeps "settled at most once" without it.
    after: async (tx, o) => {
      if (!settles(o) || o.cadetId === null) return {};
      const amount = cashToStore(o); // read from the row locked before the patch (a cash order is still pending there)
      const [settlement] = await tx
        .insert(s.settlements)
        .values({ cadetId: o.cadetId, amount, receivedAmount: amount, settledBy: userId, note: AUTO_SETTLEMENT_NOTE })
        .returning({ id: s.settlements.id });
      await tx.insert(s.settlementOrders).values({ settlementId: settlement.id, orderId: o.id, amount });
      await tx.insert(s.orderEvents).values({
        orderId: o.id,
        fromStatus: "entregado",
        toStatus: "entregado",
        userId,
        note: `Rendición #${settlement.id}`,
      });
      return {};
    },
  });
}

/** en_camino -> listo_despacho (failed delivery): clears the cadet; the reason goes in the event note. */
export async function returnToDispatch(
  db: Db,
  raw: { orderId: number; userId: number; reason: string } & SectorInput,
): Promise<DispatchResult<DispatchOrderData>> {
  const input = returnToDispatchInputSchema.safeParse(raw);
  if (!input.success) return fail("VALIDATION", input.error.issues[0]?.message ?? "Solicitud inválida");
  return move(db, input.data.orderId, input.data.userId, raw.sector, {
    op: "returnToDispatch",
    from: "en_camino",
    to: "listo_despacho",
    refusal: "no se puede devolver a despacho",
    note: input.data.reason,
    patch: () => ({ cadetId: null }),
  });
}

// ---------------------------------------------------------------- assignCadet

export type AssignCadetData = {
  cadet: { id: number; name: string };
  orders: { id: number; number: number; total: number; paymentMethod: "cash" | "transfer"; paymentStatus: "pending" | "paid" }[];
  /** Centavos the cadet collects from the customers of THIS assignment (`cashDue`: cash totals + transfer envíos). */
  cashToCollect: number;
  /** Centavos the cadet hands in to the store for THIS assignment (`cashToStore`: products of the cash orders). */
  cashToStore: number;
  count: number;
};

/** Thrown inside the transaction to roll everything back with a ready-made failure. */
class AbortAssign extends Error {
  constructor(readonly failure: DispatchFailure) {
    super("abort-assign");
  }
}

/** The failure carried by an error thrown out of `assignCadetInTx` (to roll back), or null for any other error. */
export const assignAbortFailure = (err: unknown): DispatchFailure | null => (err instanceof AbortAssign ? err.failure : null);

/** An order row as `assignCadetInTx` locked it (with its tanda, for callers that check it). */
export type AssignLockedOrder = LockedOrder & { tanda: number | null };

/** Validated input of the in-transaction core (ids already de-duplicated by `assignCadetInputSchema`). */
export type AssignCadetTxInput = { orderIds: number[]; cadetId: number; userId: number; sector: Sector | null };

/**
 * Runs AFTER the cadet and the orders are locked and BEFORE the per-order checks and any write: returning a failure
 * stops the assignment with nothing written (the caller's transaction only held the locks).
 */
export type AssignGuard<F> = (orders: AssignLockedOrder[]) => Promise<F | null>;

/**
 * Assigns 1..50 listo_despacho DELIVERY orders to one active cadet, all or nothing.
 * Lock order (deadlock-free, and cadet deactivation cannot race with it):
 *   1. the cadet row FOR UPDATE (so `setCadetActive(false)` either runs first and we see
 *      `active = false`, or waits for our commit and then sees the en_camino orders);
 *   2. ALL orders in one `ORDER BY id FOR UPDATE` statement (a deterministic order, so two
 *      overlapping batches cannot lock in opposite orders).
 * If ANY order is invalid nothing changes and `details` lists every offender.
 */
export async function assignCadet(
  db: Db,
  raw: { orderIds: number[]; cadetId: number; userId: number } & SectorInput,
): Promise<DispatchResult<AssignCadetData>> {
  const input = assignCadetInputSchema.safeParse(raw);
  if (!input.success) return fail("VALIDATION", input.error.issues[0]?.message ?? "Solicitud inválida");
  const { orderIds, cadetId, userId } = input.data;

  try {
    return await db.transaction((tx) => assignCadetInTx(tx, { orderIds, cadetId, userId, sector: raw.sector }));
  } catch (err) {
    return assignAbortFailure(err) ?? unexpected("assignCadet", err);
  }
}

/**
 * The core of `assignCadet`, inside the caller's transaction (same locks, checks and writes). A failed transition
 * THROWS (to roll the caller's transaction back): map it with `assignAbortFailure`. `guard` lets a caller add its
 * own checks on the locked rows (e.g. the tanda assignment) without a second round of locks.
 */
export async function assignCadetInTx<F = never>(
  tx: DbTransaction,
  input: AssignCadetTxInput,
  guard?: AssignGuard<F>,
): Promise<DispatchResult<AssignCadetData> | F> {
  const { orderIds, cadetId, userId, sector } = input;
  const [cadet] = await tx
    .select({ id: s.cadets.id, name: s.cadets.name, active: s.cadets.active })
    .from(s.cadets)
    .where(eq(s.cadets.id, cadetId))
    .for("update");
  if (!cadet) return fail("CADET_NOT_FOUND", "El cadete no existe");
  if (!cadet.active) return fail("CADET_INACTIVE", `El cadete ${cadet.name} está inactivo y no puede recibir pedidos`);

  const rows = await tx
    .select({ ...orderColumns, tanda: s.orders.tanda })
    .from(s.orders)
    .where(inArray(s.orders.id, orderIds))
    .orderBy(s.orders.id)
    .for("update");

  if (guard) {
    const stop = await guard(rows);
    if (stop) return stop;
  }

  const byId = new Map(rows.map((r) => [r.id, r]));
  const details: DispatchFailureDetail[] = [];
  const codes = new Set<DispatchFailureCode>();
  for (const id of [...orderIds].sort((a, b) => a - b)) {
    const o = byId.get(id);
    if (!o) {
      codes.add("NOT_FOUND");
      details.push({ orderId: id, orderNumber: null, reason: "El pedido no existe" });
    } else if (!decideTask(sector, "logistics", o.fulfillment).ok) {
      codes.add("WRONG_SECTOR");
      details.push({ orderId: id, orderNumber: o.number, reason: "Es de otro sector: lo gestiona la otra estación" });
    } else if (o.fulfillment !== "delivery") {
      codes.add("NOT_DELIVERY");
      details.push({ orderId: id, orderNumber: o.number, reason: "Es un pedido para retirar: no lleva cadete" });
    } else if (!canTransition(o.status, "en_camino", o.fulfillment)) {
      codes.add("INVALID_TRANSITION");
      details.push({ orderId: id, orderNumber: o.number, reason: `Está ${STATE_LABEL[o.status]}; tiene que estar listo para despacho` });
    }
  }
  if (details.length > 0) {
    const code: DispatchFailureCode = codes.has("NOT_FOUND")
      ? "NOT_FOUND"
      : codes.has("WRONG_SECTOR")
        ? "WRONG_SECTOR"
        : codes.has("NOT_DELIVERY")
          ? "NOT_DELIVERY"
          : "INVALID_TRANSITION";
    const list = details.map((d) => `${d.orderNumber === null ? `#${d.orderId}` : `#${d.orderNumber}`} (${d.reason})`).join("; ");
    return fail(code, `No se asignó ningún pedido. ${list}`, details);
  }

  const ordered = rows; // already ORDER BY id (the lock order)
  for (const o of ordered) {
    const moved = await transitionOrder(tx, {
      task: "logistics",
      sector,
      orderId: o.id,
      to: "en_camino",
      userId,
      note: `Asignado a ${cadet.name}`,
      event: "assigned",
      patch: { cadetId: cadet.id },
    });
    if (!moved.ok) throw new AbortAssign(fromTransition(moved));
  }

  const out = [...ordered]
    .sort((a, b) => a.id - b.id)
    .map((o) => ({ id: o.id, number: o.number, total: o.total, paymentMethod: o.paymentMethod, paymentStatus: o.paymentStatus }));
  const cashToCollect = cashToCollectOf(ordered);
  const cashToStore = cashToStoreOf(ordered);
  return { ok: true, data: { cadet: { id: cadet.id, name: cadet.name }, orders: out, cashToCollect, cashToStore, count: out.length } };
}
