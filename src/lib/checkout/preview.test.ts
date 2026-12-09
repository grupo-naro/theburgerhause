import { describe, expect, it } from "vitest";
import { orderTotals } from "@/domain/pricing";
import { menuFixture } from "@/lib/cart/fixtures";
import { buildMenuIndex } from "@/lib/cart/pricing";
import type { CartLine } from "@/lib/cart/types";
import { checkoutPreview } from "./preview";

const index = buildMenuIndex(menuFixture);
const line = (id: string, productId: number, modifierIds: number[] = []): CartLine => ({ id, productId, modifierIds, note: "" });
const lines = [line("a", 1, [201, 301]), line("b", 1), line("c", 2, [202])];

describe("checkoutPreview", () => {
  it("matches the domain orderTotals; a delivery order's envío is still to confirm (by zone): it adds nothing", () => {
    const expected = orderTotals(
      [
        { basePrice: 850000, modifiers: [{ priceDelta: 120000 }, { priceDelta: 100000 }] },
        { basePrice: 850000, modifiers: [] },
        { basePrice: 400000, modifiers: [{ priceDelta: 50000 }] },
      ],
      0,
    );
    expect(checkoutPreview(lines, index, "delivery")).toEqual({ subtotal: expected.subtotal, total: expected.subtotal, feePending: true });
  });

  it("takeaway has no envío at all", () => {
    const r = checkoutPreview(lines, index, "takeaway");
    expect(r.feePending).toBe(false);
    expect(r.total).toBe(r.subtotal);
  });

  it("ignores lines whose product is gone and never throws on an empty cart", () => {
    expect(checkoutPreview([line("x", 999)], index, "delivery")).toEqual({ subtotal: 0, total: 0, feePending: true });
    expect(checkoutPreview([], index, "takeaway")).toEqual({ subtotal: 0, total: 0, feePending: false });
  });

  it("ignores modifiers the product does not offer (same rule as the cart)", () => {
    expect(checkoutPreview([line("a", 2, [301])], index, "takeaway").subtotal).toBe(400000);
  });
});
