import type { Fulfillment } from "@/domain/order-status";
import { isManager, type Role } from "@/lib/auth/roles";

/**
 * Sector rule: orders are split BY TASK. The counter (mostrador) owns the content of every order (approve, reject,
 * edit, add-ons, reprint) and both sectors may cancel a delivery order; logistics of a delivery order (ready,
 * dispatch, cadet, tanda, delivered) belongs to the delivery sector, and of a takeaway order to the counter.
 * Pure: no db, no next/*. Actions refuse the wrong sector with WRONG_SECTOR before any write. Admin and encargado are exempt.
 */

export type Sector = "mostrador" | "delivery";
export type StationKindName = "mostrador" | "delivery";

export const WRONG_SECTOR_MESSAGE = "Este pedido es de otro sector: lo gestiona la otra estación.";

export function sectorOfFulfillment(fulfillment: Fulfillment): Sector {
  return fulfillment === "delivery" ? "delivery" : "mostrador";
}

/** Counter sales are always takeaway, so the fulfillment alone decides. */
export function sectorOfOrder(order: { fulfillment: Fulfillment }): Sector {
  return sectorOfFulfillment(order.fulfillment);
}

export type ActorSector = { ok: true; sector: Sector | null } | { ok: false; code: "STATION_REQUIRED" | "WRONG_SECTOR" };

/** The sector a user acts in: admin and encargado are exempt (null); staff act in their station's kind; no station -> cannot act. */
export function actorSectorFor(role: Role, stationKind: StationKindName | null): ActorSector {
  if (isManager(role)) return { ok: true, sector: null };
  if (stationKind === null) return { ok: false, code: "STATION_REQUIRED" };
  if (!stationAllowedForRole(role, stationKind)) return { ok: false, code: "WRONG_SECTOR" };
  return { ok: true, sector: stationKind };
}

/** The Spanish refusal an action returns for a failed `actorSectorFor`. */
export function actorRefusal(code: "STATION_REQUIRED" | "WRONG_SECTOR"): { ok: false; code: typeof code; message: string } {
  return { ok: false, code, message: code === "WRONG_SECTOR" ? WRONG_SECTOR_MESSAGE : "Elegí tu estación para trabajar" };
}

export type SectorDecision = { ok: true } | { ok: false; code: "WRONG_SECTOR"; message: string };

/** The kind of work an action does on an order. */
export type OrderTask = "content" | "cancel" | "logistics";

/**
 * Sectors allowed to do a task on an order: content work (approve, reject, edit, add-ons, reprint) is always the
 * counter's; cancelling a delivery order is shared by both; logistics (ready, dispatch, cadet, tanda, delivered)
 * follows the fulfillment.
 */
export function sectorsForTask(task: OrderTask, fulfillment: Fulfillment): Sector[] {
  if (task === "content") return ["mostrador"];
  if (task === "cancel") return fulfillment === "delivery" ? ["mostrador", "delivery"] : ["mostrador"];
  return [sectorOfFulfillment(fulfillment)];
}

/** `actor` null/undefined = unrestricted (admin/encargado). */
export function decideTask(actor: Sector | null | undefined, task: OrderTask, fulfillment: Fulfillment): SectorDecision {
  if (actor == null || sectorsForTask(task, fulfillment).includes(actor)) return { ok: true };
  return { ok: false, code: "WRONG_SECTOR", message: WRONG_SECTOR_MESSAGE };
}

/** Supported role/station combinations: staff work at the station kind of their own sector (admin anywhere). */
export function stationAllowedForRole(role: Role, kind: StationKindName): boolean {
  if (isManager(role)) return true;
  if (role === "cocina") return false; // the kitchen has no station: it only uses the TV screen (/pantalla)
  return role === "cajera" ? kind === "mostrador" : kind === "delivery";
}
