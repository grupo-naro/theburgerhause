import { describe, expect, it } from "vitest";
import { aboutFromForm, parseAbout } from "./about";
import { DEFAULT_ABOUT, isAboutVisible } from "./about-defaults";
import { aboutInputSchema } from "./about-schemas";

describe("parseAbout", () => {
  it("missing value -> the defaults", () => {
    expect(parseAbout(undefined)).toEqual(DEFAULT_ABOUT);
  });
  it("garbage -> the defaults", () => {
    for (const v of [42, "x", null, [], { enabled: "yes" }, { enabled: true, title: 1, text: "", cards: [] }]) {
      expect(parseAbout(v)).toEqual(DEFAULT_ABOUT);
    }
  });
  it("keeps a valid stored value, including an empty card list", () => {
    const v = { enabled: false, title: "Quiénes somos", text: "", cards: [] };
    expect(parseAbout(v)).toEqual(v);
  });
  it("drops invalid cards and cuts after 6", () => {
    const ok = { icon: "star", title: "A", text: "" };
    const got = parseAbout({
      enabled: true,
      title: "N",
      text: "t",
      cards: [ok, { icon: "rocket", title: "B", text: "" }, ...Array(7).fill(ok)],
    });
    expect(got.cards).toHaveLength(6);
    expect(got.cards.every((c) => c.icon === "star")).toBe(true);
  });
});

describe("isAboutVisible", () => {
  it("hidden when disabled, or when there is no text and no card", () => {
    expect(isAboutVisible({ ...DEFAULT_ABOUT, enabled: false })).toBe(false);
    expect(isAboutVisible({ ...DEFAULT_ABOUT, text: " ", cards: [] })).toBe(false);
    expect(isAboutVisible({ ...DEFAULT_ABOUT, text: "", cards: DEFAULT_ABOUT.cards.slice(0, 1) })).toBe(true);
    expect(isAboutVisible(DEFAULT_ABOUT)).toBe(true);
  });
});

describe("aboutInputSchema", () => {
  it("accepts the defaults and trims", () => {
    expect(aboutInputSchema.parse({ ...DEFAULT_ABOUT, title: "  Hola  " }).title).toBe("Hola");
    expect(aboutInputSchema.parse(DEFAULT_ABOUT)).toEqual(DEFAULT_ABOUT);
  });
  it("bounds lengths, requires titles, limits icons and cards", () => {
    const card = { icon: "team", title: "T", text: "" };
    const bad = [
      { title: "" },
      { title: "x".repeat(61) },
      { text: "x".repeat(1001) },
      { cards: [{ ...card, title: " " }] },
      { cards: [{ ...card, title: "x".repeat(41) }] },
      { cards: [{ ...card, text: "x".repeat(401) }] },
      { cards: [{ ...card, icon: "rocket" }] },
      { cards: Array(7).fill(card) },
      { cards: null },
    ];
    for (const over of bad) expect(aboutInputSchema.safeParse({ ...DEFAULT_ABOUT, ...over }).success).toBe(false);
  });
});

describe("aboutFromForm", () => {
  const fd = (entries: Record<string, string>) => {
    const f = new FormData();
    for (const [k, v] of Object.entries(entries)) f.set(k, v);
    return f;
  };
  it("reads the checkbox, the texts and the JSON card list", () => {
    const cards = [{ icon: "moto", title: "Héroes", text: "Rápidos" }];
    expect(aboutFromForm(fd({ enabled: "on", title: "N", text: "T", cards: JSON.stringify(cards) }))).toEqual({
      enabled: true,
      title: "N",
      text: "T",
      cards,
    });
    expect(aboutFromForm(fd({ title: "N", text: "", cards: "[]" }))).toMatchObject({ enabled: false, cards: [] });
  });
  it("a missing or unparseable card list fails validation on `cards`", () => {
    for (const f of [fd({ title: "N", text: "", cards: "{" }), fd({ title: "N", text: "" })]) {
      const r = aboutInputSchema.safeParse(aboutFromForm(f));
      expect(r.success).toBe(false);
      expect(r.error?.issues[0].path).toEqual(["cards"]);
    }
  });
});
