import { describe, expect, it } from "vitest";
import { capabilitiesFor } from "./roles";

const FULL = { canAssign: true, canControlDelivery: true, canRender: true, canControlCounter: true, canEditContent: true, canCancelDelivery: true };

describe("capabilitiesFor", () => {
  it.each([
    ["admin", FULL],
    ["encargado", FULL],
    ["encargada_delivery", { canAssign: true, canControlDelivery: true, canRender: true, canControlCounter: false, canEditContent: false, canCancelDelivery: true }],
    ["cajera", { canAssign: false, canControlDelivery: false, canRender: false, canControlCounter: true, canEditContent: true, canCancelDelivery: true }],
    ["cocina", { canAssign: false, canControlDelivery: false, canRender: false, canControlCounter: false, canEditContent: false, canCancelDelivery: false }],
  ] as const)("%s", (role, caps) => expect(capabilitiesFor(role)).toEqual(caps));
});
