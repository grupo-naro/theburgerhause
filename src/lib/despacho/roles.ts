import type { Role } from "@/lib/auth/roles";

export type Capabilities = {
  /** Select delivery orders and assign them to a cadet. */
  canAssign: boolean;
  /** Entregado / Volver a despacho on en-camino orders. */
  canControlDelivery: boolean;
  /** Open the cadet's rendicion. */
  canRender: boolean;
  /** Ready / pickup / delivered for counter and takeaway orders. */
  canControlCounter: boolean;
  /** Approve-side work on an order's content: Editar, Agregar productos, Reimprimir. */
  canEditContent: boolean;
  /** Cancel a delivery order that is already in the kitchen. */
  canCancelDelivery: boolean;
};

const FULL: Capabilities = { canAssign: true, canControlDelivery: true, canRender: true, canControlCounter: true, canEditContent: true, canCancelDelivery: true };

const BY_ROLE: Record<Role, Capabilities> = {
  admin: FULL,
  encargado: FULL,
  encargada_delivery: { canAssign: true, canControlDelivery: true, canRender: true, canControlCounter: false, canEditContent: false, canCancelDelivery: true },
  cocina: { canAssign: false, canControlDelivery: false, canRender: false, canControlCounter: false, canEditContent: false, canCancelDelivery: false },
  cajera: { canAssign: false, canControlDelivery: false, canRender: false, canControlCounter: true, canEditContent: true, canCancelDelivery: true },
};

/** What each role sees as actionable on the board. The server actions are the real boundary. */
export const capabilitiesFor = (role: Role): Capabilities => ({ ...BY_ROLE[role] });
