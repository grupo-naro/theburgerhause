import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { closeDb } from "@/db/client";
import * as s from "@/db/schema";
import { resetDb, testDb } from "@/db/test-utils";
import { getAbout, saveAbout } from "./about";
import { DEFAULT_ABOUT } from "./about-defaults";
import { DEFAULT_SETTINGS, getSettings } from "./index";

const db = () => testDb();
const valid = {
  enabled: true,
  title: "  Quiénes somos ",
  text: "Línea 1\nLínea 2",
  cards: [{ icon: "star", title: "La casa", text: "Desde 2019" }],
};
const rows = () => db().select().from(s.settings).where(eq(s.settings.key, "about"));

beforeEach(resetDb);
afterAll(closeDb);

describe("about", () => {
  it("an empty table reads the defaults", async () => {
    expect(await getAbout(db())).toEqual(DEFAULT_ABOUT);
  });
  it("saves the whole object (trimmed) in one row and reads it back", async () => {
    expect(await saveAbout(db(), valid)).toEqual({ ok: true, data: null });
    expect(await getAbout(db())).toEqual({ ...valid, title: "Quiénes somos" });
    expect(await rows()).toHaveLength(1);
  });
  it("a second save overwrites, still one row; an empty card list stays empty", async () => {
    await saveAbout(db(), valid);
    await saveAbout(db(), { ...valid, cards: [] });
    expect((await getAbout(db())).cards).toEqual([]);
    expect(await rows()).toHaveLength(1);
  });
  it("an invalid card gives a per-card field error and writes nothing", async () => {
    const r = await saveAbout(db(), { ...valid, cards: [{ icon: "team", title: "", text: "" }] });
    expect(r).toEqual({ ok: false, fieldErrors: { "cards.0.title": expect.any(String) } });
    expect(await rows()).toHaveLength(0);
  });
  it("does not leak into the other settings", async () => {
    await saveAbout(db(), valid);
    expect(await getSettings(db())).toEqual(DEFAULT_SETTINGS);
  });
});
