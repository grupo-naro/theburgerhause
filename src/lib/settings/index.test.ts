import { describe, expect, it } from "vitest";
import { DEFAULT_CLOSED_MESSAGE, DEFAULT_SETTINGS, parseSettings } from "./index";

describe("parseSettings", () => {
  it("returns the documented defaults for an empty table", () => {
    expect(parseSettings([])).toEqual(DEFAULT_SETTINGS);
    expect(DEFAULT_SETTINGS).toEqual({
      storeName: "The Burger House 828",
      storeAddress: "",
      storePhone: "",
      whatsapp: "",
      bankAlias: "",
      bankCbu: "",
      deliveryFee: 0,
      acceptingOrders: true,
      openingHoursText: "",
      businessDayCutoff: "06:00",
      basePrepMinutes: 25,
      deliveryTravelMinutes: 15,
      closedMessage: "Por el momento no estamos tomando pedidos.",
      instagram: "",
    });
  });
  it("reads known keys and merges the rest with defaults", () => {
    const s = parseSettings([
      { key: "store_name", value: "Mi local" },
      { key: "delivery_fee", value: 150000 },
      { key: "accepting_orders", value: false },
      { key: "bank_alias", value: "burger.828" },
    ]);
    expect(s).toMatchObject({
      storeName: "Mi local",
      deliveryFee: 150000,
      acceptingOrders: false,
      bankAlias: "burger.828",
      bankCbu: "",
    });
  });
  it("tolerates garbage values by falling back to the default of that key", () => {
    const s = parseSettings([
      { key: "store_name", value: 42 },
      { key: "store_address", value: null },
      { key: "bank_cbu", value: { a: 1 } },
      { key: "delivery_fee", value: "abc" },
      { key: "accepting_orders", value: "yes" },
      { key: "opening_hours_text", value: ["x"] },
    ]);
    expect(s).toEqual(DEFAULT_SETTINGS);
  });
  it("rejects negative, fractional and non-finite fees", () => {
    for (const v of [-1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, "100"]) {
      expect(parseSettings([{ key: "delivery_fee", value: v }]).deliveryFee).toBe(0);
    }
  });
  it("falls back to the default for garbage minutes", () => {
    for (const v of ["abc", -1, 9999, 1.5, null]) {
      expect(parseSettings([{ key: "base_prep_minutes", value: v }]).basePrepMinutes).toBe(25);
      expect(parseSettings([{ key: "delivery_travel_minutes", value: v }]).deliveryTravelMinutes).toBe(15);
    }
    expect(parseSettings([{ key: "base_prep_minutes", value: 4 }]).basePrepMinutes).toBe(25);
    expect(parseSettings([{ key: "delivery_travel_minutes", value: 121 }]).deliveryTravelMinutes).toBe(15);
    expect(parseSettings([{ key: "delivery_travel_minutes", value: 0 }]).deliveryTravelMinutes).toBe(0);
  });
  it("reads the closed message; a blank or garbage one falls back to the default", () => {
    expect(parseSettings([{ key: "closed_message", value: "Hoy cerramos por inventario." }]).closedMessage).toBe(
      "Hoy cerramos por inventario.",
    );
    for (const v of ["", "   ", 42, null]) {
      expect(parseSettings([{ key: "closed_message", value: v }]).closedMessage).toBe(DEFAULT_CLOSED_MESSAGE);
    }
  });
  it("ignores unknown keys", () => {
    expect(parseSettings([{ key: "something_else", value: "x" }])).toEqual(DEFAULT_SETTINGS);
  });
});
