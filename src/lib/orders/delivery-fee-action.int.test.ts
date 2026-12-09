import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", async () => (await import("@/test-support/next-mocks")).nextNavigationMock);
vi.mock("@/lib/auth/require-role", () => ({ requireRole: vi.fn() }));
vi.mock("@/lib/orders/delivery-fee", async (importOriginal) => {
  const m = await importOriginal<typeof import("@/lib/orders/delivery-fee")>();
  return { ...m, setDeliveryFee: vi.fn(m.setDeliveryFee) };
});

import { closeDb } from "@/db/client";
import { resetDb } from "@/db/test-utils";
import { requireRole } from "@/lib/auth/require-role";
import { AuthError, type AuthSession, type Role } from "@/lib/auth/roles";
import { setDeliveryFeeAction } from "@/app/(staff)/despacho/actions";
import { orderRow, preparingWebOrder } from "@/test-support/dispatch";
import { seedMenuAndStaff, type Fx } from "@/test-support/orders";
import { setDeliveryFee } from "./delivery-fee";

let fx: Fx;
const session = (role: Role, station: "mostrador" | "delivery" | null): AuthSession => ({
  user: { id: fx.userId, name: "U", username: "u", role },
  stationId: station === "mostrador" ? fx.stationId : station === "delivery" ? fx.otherStationId : null,
  stationKind: station,
  sessionId: "x",
});
const as = (role: Role, station: "mostrador" | "delivery" | null = "mostrador") => vi.mocked(requireRole).mockResolvedValue(session(role, station));
const form = (orderId: number, feePesos: string) => {
  const f = new FormData();
  f.set("orderId", String(orderId));
  f.set("feePesos", feePesos);
  return f;
};

beforeEach(async () => {
  await resetDb();
  vi.clearAllMocks();
  fx = await seedMenuAndStaff();
});
afterAll(closeDb);

describe("setDeliveryFeeAction", () => {
  it("the cashier types pesos: the core gets cents, the session's user and station", async () => {
    const o = await preparingWebOrder(fx, { fulfillment: "delivery" });
    as("cajera");
    expect(await setDeliveryFeeAction(null, form(o.id, "2000"))).toMatchObject({ ok: true, data: { deliveryFee: 2000_00 } });
    expect(vi.mocked(setDeliveryFee).mock.calls[0][1]).toMatchObject({ orderId: o.id, userId: fx.userId, stationId: fx.stationId, fee: 2000_00, sector: "mostrador" });
    expect(await orderRow(o.id)).toMatchObject({ deliveryFee: 2000_00 });
  });

  it("requires cajera, admin or encargado (never the delivery manager or the kitchen)", async () => {
    const o = await preparingWebOrder(fx, { fulfillment: "delivery" });
    as("cajera");
    await setDeliveryFeeAction(null, form(o.id, "2000"));
    expect(requireRole).toHaveBeenCalledWith("cajera", "admin", "encargado");
  });

  it("a forbidden role gets an error and the core is not called", async () => {
    const o = await preparingWebOrder(fx, { fulfillment: "delivery" });
    vi.mocked(requireRole).mockRejectedValue(new AuthError("FORBIDDEN"));
    expect(await setDeliveryFeeAction(null, form(o.id, "2000"))).toMatchObject({ ok: false });
    expect(setDeliveryFee).not.toHaveBeenCalled();
  });

  it.each(["", "5.5", "-1", "abc", "1000001"])("%j is refused before the core with the cashier's message", async (text) => {
    const o = await preparingWebOrder(fx, { fulfillment: "delivery" });
    as("cajera");
    expect(await setDeliveryFeeAction(null, form(o.id, text))).toEqual({
      ok: false,
      code: "VALIDATION",
      message: "Escribí el precio del envío en pesos, sin puntos ni centavos.",
    });
    expect(setDeliveryFee).not.toHaveBeenCalled();
  });
});
