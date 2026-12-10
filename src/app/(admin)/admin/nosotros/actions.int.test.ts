import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", async () => (await import("@/test-support/next-mocks")).nextNavigationMock);
vi.mock("@/lib/auth/require-role", () => ({ requireRole: vi.fn() }));
vi.mock("@/lib/settings/cache", () => ({ invalidateAbout: vi.fn() }));

import { closeDb } from "@/db/client";
import * as s from "@/db/schema";
import { resetDb, testDb } from "@/db/test-utils";
import { requireRole } from "@/lib/auth/require-role";
import type { AuthSession } from "@/lib/auth/roles";
import { getAbout } from "@/lib/settings/about";
import { invalidateAbout } from "@/lib/settings/cache";
import { form } from "@/test-support/next-mocks";
import { saveAboutAction } from "./actions";

const admin: AuthSession = { user: { id: 1, name: "A", username: "a", role: "admin" }, stationId: null, stationKind: null, sessionId: "x" };
const cards = [{ icon: "star", title: "La casa", text: "Desde 2019" }];
const valid = (over: Record<string, string> = {}) =>
  form({ enabled: "on", title: "Quiénes somos", text: "Hola", cards: JSON.stringify(cards), ...over });

beforeEach(async () => {
  await resetDb();
  vi.clearAllMocks();
  vi.mocked(requireRole).mockResolvedValue(admin);
});
afterAll(closeDb);

describe("saveAboutAction", () => {
  it("saves, refreshes the store and confirms", async () => {
    expect(await saveAboutAction({}, valid())).toEqual({ message: "Nosotros guardado" });
    expect(invalidateAbout).toHaveBeenCalledOnce();
    expect(await getAbout(testDb())).toEqual({ enabled: true, title: "Quiénes somos", text: "Hola", cards });
  });
  it("an invalid card returns its field error; nothing written, nothing refreshed", async () => {
    const r = await saveAboutAction({}, valid({ cards: JSON.stringify([{ icon: "team", title: " ", text: "" }]) }));
    expect(r.fieldErrors?.["cards.0.title"]).toBeTruthy();
    expect(r.error).toBeTruthy();
    expect(invalidateAbout).not.toHaveBeenCalled();
    expect(await testDb().select().from(s.settings)).toHaveLength(0);
  });
});
