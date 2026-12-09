import { eq } from "drizzle-orm";
import type { Db } from "@/db/client";
import * as s from "@/db/schema";
import type { OrderStatus } from "@/domain/order-status";
import { formatARS } from "@/domain/money";
import { ORDERS_CHANNEL } from "@/lib/events/channels";
import { notifyInTx } from "@/lib/events/notify";
import { z } from "@/lib/zod";
import { DELIVERY_FEE_MAX } from "./approve-order";
import { pgErrorCode } from "./create-order";
import { enqueueUpdatedDeliveryTicket, printStationFor } from "./print-jobs";
import { decideTask, type Sector } from "./sector";
import { failure, isId, UNEXPECTED_MESSAGE, type OrderResult } from "./transition";

/**
 * The cashier corrects the envío (by zone) of an approved delivery order before it leaves. No next/*.
 */

export const DELIVERY_FEE_STATE_MESSAGE = "El envío solo se puede cambiar mientras el pedido está en preparación o listo para despacho.";
const EDITABLE_STATUSES: OrderStatus[] = ["en_preparacion", "listo_despacho"];
const feeSchema = z.number().int().min(0).max(DELIVERY_FEE_MAX);

export type SetDeliveryFeeInput = {
  orderId: number;
  userId: number;
  /** Sector of the acting station (null = admin/encargado, exempt). Only the counter side edits the envío. */
  sector: Sector | null;
  /** The acting station: the updated delivery ticket prints there when it is a Mostrador one, else at the order's. */
  stationId: number | null;
  /** Centavos. */
  fee: number;
};
export type SetDeliveryFeeData = { orderId: number; deliveryFee: number; total: number; printJobIds: number[] };

/**
 * Locks the order, applies the sector rule (task "content"), writes the envío and the total (subtotal + envío), an
 * order event ("Envío: $X (antes: $Y)"), re-prints the delivery ticket marked TICKET ACTUALIZADO and queues the
 * realtime "updated". The same value is a successful no-op (no event, no ticket).
 */
export async function setDeliveryFee(db: Db, input: SetDeliveryFeeInput): Promise<OrderResult<SetDeliveryFeeData>> {
  const { orderId, userId, sector, stationId } = input;
  if (!isId(orderId) || !isId(userId)) return failure("VALIDATION", "Solicitud inválida");
  const fee = feeSchema.safeParse(input.fee);
  if (!fee.success) return failure("VALIDATION", "El precio del envío no es válido");

  try {
    return await db.transaction(async (tx): Promise<OrderResult<SetDeliveryFeeData>> => {
      const [o] = await tx
        .select({
          status: s.orders.status,
          fulfillment: s.orders.fulfillment,
          subtotal: s.orders.subtotal,
          deliveryFee: s.orders.deliveryFee,
          deliveryFeeSet: s.orders.deliveryFeeSet,
          total: s.orders.total,
          stationId: s.orders.stationId,
        })
        .from(s.orders)
        .where(eq(s.orders.id, orderId))
        .for("update");
      if (!o) return failure("NOT_FOUND", "El pedido no existe");
      const sectorOk = decideTask(sector, "content", o.fulfillment);
      if (!sectorOk.ok) return failure("WRONG_SECTOR", sectorOk.message);
      if (o.fulfillment !== "delivery") return failure("VALIDATION", "Solo los pedidos de delivery tienen envío.");
      if (!EDITABLE_STATUSES.includes(o.status)) return failure("INVALID_STATE", DELIVERY_FEE_STATE_MESSAGE);
      if (o.deliveryFeeSet && o.deliveryFee === fee.data) {
        return { ok: true, data: { orderId, deliveryFee: o.deliveryFee, total: o.total, printJobIds: [] } };
      }

      const total = o.subtotal + fee.data;
      await tx.update(s.orders).set({ deliveryFee: fee.data, deliveryFeeSet: true, total }).where(eq(s.orders.id, orderId));
      await tx.insert(s.orderEvents).values({
        orderId,
        fromStatus: o.status,
        toStatus: o.status,
        userId,
        note: o.deliveryFeeSet ? `Envío: ${formatARS(fee.data)} (antes: ${formatARS(o.deliveryFee)})` : `Envío: ${formatARS(fee.data)}`,
      });
      const printAt = await printStationFor(tx, stationId, o.stationId);
      const printJobIds = printAt === null ? [] : await enqueueUpdatedDeliveryTicket(tx, { orderId, stationId: printAt });
      await notifyInTx(tx, ORDERS_CHANNEL, { orderId, status: o.status, event: "updated" });
      return { ok: true, data: { orderId, deliveryFee: fee.data, total, printJobIds } };
    });
  } catch (e) {
    console.error("[orders] setDeliveryFee failed", pgErrorCode(e) ?? "");
    return failure("UNEXPECTED", UNEXPECTED_MESSAGE);
  }
}
