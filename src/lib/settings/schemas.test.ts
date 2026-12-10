import { describe, expect, it } from "vitest";
import { settingsInputSchema } from "./schemas";

const base = {
  storeName: "The Burger House 828",
  storeAddress: "Calle 1",
  storePhone: "",
  whatsapp: "",
  bankAlias: "",
  bankCbu: "",
  acceptingOrders: true,
  openingHoursText: "",
  businessDayCutoff: "06:00",
  basePrepMinutes: 25,
  deliveryTravelMinutes: 15,
  closedMessage: "",
  instagram: "",
};

describe("minutes", () => {
  it("enforces ranges", () => {
    expect(settingsInputSchema.safeParse({ ...base, basePrepMinutes: 4 }).success).toBe(false);
    expect(settingsInputSchema.safeParse({ ...base, basePrepMinutes: 181 }).success).toBe(false);
    expect(settingsInputSchema.safeParse({ ...base, deliveryTravelMinutes: 121 }).success).toBe(false);
    expect(settingsInputSchema.safeParse({ ...base, deliveryTravelMinutes: 0, basePrepMinutes: 5 }).success).toBe(true);
  });
});

describe("settingsInputSchema", () => {
  it("accepts a full valid input and blank optional fields", () => {
    expect(settingsInputSchema.safeParse(base).success).toBe(true);
  });
  it("cbu: blank or exactly 22 digits", () => {
    expect(settingsInputSchema.safeParse({ ...base, bankCbu: "1".repeat(22) }).success).toBe(true);
    for (const bankCbu of ["1".repeat(21), "1".repeat(23), "12345678901234567890ab", "1234 5678 9012 3456 7890 12"]) {
      expect(settingsInputSchema.safeParse({ ...base, bankCbu }).success).toBe(false);
    }
  });
  it("alias: up to 40 of letters, digits, dot, underscore, dash", () => {
    expect(settingsInputSchema.safeParse({ ...base, bankAlias: "burger.house_828-x" }).success).toBe(true);
    expect(settingsInputSchema.safeParse({ ...base, bankAlias: "a".repeat(41) }).success).toBe(false);
    for (const bankAlias of ["con espacio", "ñandú", "a@b", "a/b"]) {
      expect(settingsInputSchema.safeParse({ ...base, bankAlias }).success).toBe(false);
    }
  });
  it("trims text and requires a store name", () => {
    expect(settingsInputSchema.parse({ ...base, storeName: "  Local  " }).storeName).toBe("Local");
    expect(settingsInputSchema.safeParse({ ...base, storeName: "  " }).success).toBe(false);
  });
  it("the envío is not a setting anymore (typed by the cashier, by zone): the form is valid without it", () => {
    const r = settingsInputSchema.safeParse({ ...base, deliveryFeePesos: 1500 }); // an old form field is dropped
    expect(r.success).toBe(true);
    expect(r.success && "deliveryFeePesos" in r.data).toBe(false);
  });
  it("bounds the text lengths", () => {
    expect(settingsInputSchema.safeParse({ ...base, storeName: "x".repeat(81) }).success).toBe(false);
    expect(settingsInputSchema.safeParse({ ...base, storeAddress: "x".repeat(201) }).success).toBe(false);
    expect(settingsInputSchema.safeParse({ ...base, openingHoursText: "x".repeat(501) }).success).toBe(false);
    expect(settingsInputSchema.safeParse({ ...base, closedMessage: "x".repeat(300) }).success).toBe(true);
    expect(settingsInputSchema.safeParse({ ...base, closedMessage: "x".repeat(301) }).success).toBe(false);
  });
  it("phones allow digits, spaces, + - ( ) only", () => {
    expect(settingsInputSchema.safeParse({ ...base, storePhone: "+54 (11) 5555-1234", whatsapp: "5491155551234" }).success).toBe(
      true,
    );
    expect(settingsInputSchema.safeParse({ ...base, whatsapp: "wa me" }).success).toBe(false);
    expect(settingsInputSchema.safeParse({ ...base, storePhone: "1".repeat(31) }).success).toBe(false);
  });
});

describe("instagram", () => {
  it("normalizes a pasted @user or profile link to the bare user", () => {
    for (const v of ["theburgerhouse_828", "@theburgerhouse_828", " https://www.instagram.com/theburgerhouse_828/ ", "instagram.com/theburgerhouse_828"]) {
      expect(settingsInputSchema.parse({ ...base, instagram: v }).instagram).toBe("theburgerhouse_828");
    }
    expect(settingsInputSchema.parse({ ...base, instagram: "" }).instagram).toBe("");
  });
  it("rejects anything that is not a handle", () => {
    for (const instagram of ["con espacio", "a".repeat(31), "user!", "https://facebook.com/x"]) {
      expect(settingsInputSchema.safeParse({ ...base, instagram }).success).toBe(false);
    }
  });
});

describe("businessDayCutoff", () => {
  it("accepts HH:MM", () => {
    for (const businessDayCutoff of ["00:00", "06:00", "23:59"]) expect(settingsInputSchema.safeParse({ ...base, businessDayCutoff }).success).toBe(true);
  });
  it("rejects anything else", () => {
    for (const businessDayCutoff of ["", "6:00", "24:00", "06:60", "06", "ab:cd"]) expect(settingsInputSchema.safeParse({ ...base, businessDayCutoff }).success).toBe(false);
  });
});
