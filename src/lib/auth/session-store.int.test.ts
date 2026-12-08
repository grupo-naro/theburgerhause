import { createHash } from "node:crypto";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { closeDb } from "@/db/client";
import * as s from "@/db/schema";
import { resetDb, testDb } from "@/db/test-utils";
import {
  createSession,
  deleteExpiredSessions,
  KIOSK_SESSION_TTL_MS,
  SESSION_TTL_MS,
  sessionTtlMs,
  revokeSession,
  revokeUserSessions,
  setSessionStation,
  deactivatedSessionUser,
  validateSessionToken,
} from "@/lib/auth/session-store";

const db = () => testDb();
const HOUR = 3_600_000;
const NOW = new Date("2026-10-14T12:00:00Z");
const at = (hours: number) => new Date(NOW.getTime() + hours * HOUR);
const sha256 = (v: string) => createHash("sha256").update(v).digest("hex");

async function makeUser(over: Partial<typeof s.users.$inferInsert> = {}) {
  const [u] = await db()
    .insert(s.users)
    .values({ name: "Ana", username: `ana${Math.random()}`, passwordHash: "x", role: "cajera", ...over })
    .returning();
  return u;
}

async function rowFor(token: string) {
  const [row] = await db().select().from(s.sessions).where(eq(s.sessions.id, sha256(token)));
  return row;
}

beforeEach(resetDb);
afterAll(closeDb);

describe("session-store", () => {
  it("stores sha256(token), never the raw token, and expires in 12h", async () => {
    const u = await makeUser();
    const { token, expiresAt } = await createSession(db(), { userId: u.id, now: NOW });
    expect(expiresAt).toEqual(at(12));
    const rows = await db().select().from(s.sessions);
    expect(rows).toHaveLength(1);
    expect(rows.some((r) => r.id === token)).toBe(false);
    expect(rows[0].id).toBe(sha256(token));
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });

  it("validate returns the user and stationId", async () => {
    const u = await makeUser({ role: "encargada_delivery", name: "Eli" });
    const [st] = await db().insert(s.stations).values({ name: "Mostrador 1", kind: "mostrador" }).returning();
    const { token } = await createSession(db(), { userId: u.id, stationId: st.id, now: NOW });
    const session = await validateSessionToken(db(), token, at(1));
    expect(session).toEqual({
      user: { id: u.id, name: "Eli", username: u.username, role: "encargada_delivery" },
      stationId: st.id,
      stationKind: "mostrador",
      sessionId: sha256(token),
    });
  });

  it("returns null for an expired session", async () => {
    const u = await makeUser();
    const { token } = await createSession(db(), { userId: u.id, now: NOW });
    expect(await validateSessionToken(db(), token, at(12))).toBeNull();
    expect(await validateSessionToken(db(), token, at(13))).toBeNull();
  });

  it("renews the expiration when less than 6h remain", async () => {
    const u = await makeUser();
    const { token } = await createSession(db(), { userId: u.id, now: NOW });
    expect(await validateSessionToken(db(), token, at(7))).not.toBeNull();
    expect((await rowFor(token)).expiresAt).toEqual(at(19));
  });

  it("does not write when 6h or more remain", async () => {
    const u = await makeUser();
    const { token } = await createSession(db(), { userId: u.id, now: NOW });
    expect(await validateSessionToken(db(), token, at(1))).not.toBeNull();
    expect((await rowFor(token)).expiresAt).toEqual(at(12));
  });

  it("revoked token stops working", async () => {
    const u = await makeUser();
    const { token } = await createSession(db(), { userId: u.id, now: NOW });
    await revokeSession(db(), token);
    expect(await validateSessionToken(db(), token, at(1))).toBeNull();
    expect(await rowFor(token)).toBeUndefined();
  });

  it("revokeUserSessions kills all sessions of that user but not others", async () => {
    const a = await makeUser();
    const b = await makeUser();
    const a1 = await createSession(db(), { userId: a.id, now: NOW });
    const a2 = await createSession(db(), { userId: a.id, now: NOW });
    const b1 = await createSession(db(), { userId: b.id, now: NOW });
    await revokeUserSessions(db(), a.id);
    expect(await validateSessionToken(db(), a1.token, at(1))).toBeNull();
    expect(await validateSessionToken(db(), a2.token, at(1))).toBeNull();
    expect(await validateSessionToken(db(), b1.token, at(1))).not.toBeNull();
  });

  it("returns null for an inactive user", async () => {
    const u = await makeUser();
    const { token } = await createSession(db(), { userId: u.id, now: NOW });
    await db().update(s.users).set({ active: false }).where(eq(s.users.id, u.id));
    expect(await validateSessionToken(db(), token, at(1))).toBeNull();
  });

  it("deactivatedSessionUser: a live session of an inactive user names the user, and works again on reactivation", async () => {
    const u = await makeUser({ name: "Ana Pérez" });
    const { token } = await createSession(db(), { userId: u.id, now: NOW });
    expect(await deactivatedSessionUser(db(), token, at(1))).toBeNull(); // active: not a deactivated session
    await db().update(s.users).set({ active: false }).where(eq(s.users.id, u.id));
    expect(await deactivatedSessionUser(db(), token, at(1))).toEqual({ name: "Ana Pérez" });
    const before = await rowFor(token);
    expect(await deactivatedSessionUser(db(), token, at(7))).toEqual({ name: "Ana Pérez" });
    expect((await rowFor(token)).expiresAt).toEqual(before.expiresAt); // waiting does not slide the session
    await db().update(s.users).set({ active: true }).where(eq(s.users.id, u.id));
    expect(await validateSessionToken(db(), token, at(1))).not.toBeNull();
  });

  it("deactivatedSessionUser is null for unknown, garbage or expired sessions", async () => {
    const u = await makeUser({ active: false });
    const { token } = await createSession(db(), { userId: u.id, now: NOW });
    expect(await deactivatedSessionUser(db(), token, at(13))).toBeNull();
    expect(await deactivatedSessionUser(db(), "nope", at(1))).toBeNull();
    expect(await deactivatedSessionUser(db(), "", at(1))).toBeNull();
  });

  it("setSessionStation updates the station", async () => {
    const u = await makeUser();
    const [st] = await db().insert(s.stations).values({ name: "Delivery", kind: "delivery" }).returning();
    const { token } = await createSession(db(), { userId: u.id, now: NOW });
    await setSessionStation(db(), token, st.id);
    expect((await rowFor(token)).stationId).toBe(st.id);
    await setSessionStation(db(), token, null);
    expect((await rowFor(token)).stationId).toBeNull();
  });

  it("returns null (no throw) for unknown or garbage tokens", async () => {
    expect(await validateSessionToken(db(), "nope", NOW)).toBeNull();
    expect(await validateSessionToken(db(), "", NOW)).toBeNull();
    expect(await validateSessionToken(db(), "%%%\u0000x".repeat(50), NOW)).toBeNull();
  });

  it("the cocina user (the counter TV) gets a long session that does not expire by inactivity", async () => {
    const tv = await makeUser({ role: "cocina", name: "Pantalla" });
    const { token, expiresAt } = await createSession(db(), { userId: tv.id, now: NOW });
    expect(expiresAt).toEqual(at(KIOSK_SESSION_TTL_MS / HOUR));
    expect(KIOSK_SESSION_TTL_MS).toBeGreaterThanOrEqual(365 * 24 * HOUR);
    // Left alone for days (TV off over a long weekend): still valid.
    expect(await validateSessionToken(db(), token, at(24 * 10))).not.toBeNull();
    // Used again after half its life: slides to a full new term.
    const later = at(KIOSK_SESSION_TTL_MS / HOUR / 2 + 1);
    expect(await validateSessionToken(db(), token, later)).not.toBeNull();
    expect((await rowFor(token)).expiresAt).toEqual(new Date(later.getTime() + KIOSK_SESSION_TTL_MS));
  });

  it("only the cocina role: other roles keep the 12 h sliding session", async () => {
    for (const role of ["cajera", "encargada_delivery", "encargado", "admin"] as const) {
      expect(sessionTtlMs(role)).toBe(SESSION_TTL_MS);
      const u = await makeUser({ role });
      const { token, expiresAt } = await createSession(db(), { userId: u.id, now: NOW });
      expect(expiresAt).toEqual(at(12));
      expect(await validateSessionToken(db(), token, at(13))).toBeNull();
    }
    expect(sessionTtlMs("cocina")).toBe(KIOSK_SESSION_TTL_MS);
  });

  it("a long session whose user is no longer cocina is cut down to the 12 h of the new role", async () => {
    const u = await makeUser({ role: "cocina" });
    const { token } = await createSession(db(), { userId: u.id, now: NOW });
    await db().update(s.users).set({ role: "cajera" }).where(eq(s.users.id, u.id));
    expect(await validateSessionToken(db(), token, at(1))).not.toBeNull();
    expect((await rowFor(token)).expiresAt).toEqual(at(13));
    expect(await validateSessionToken(db(), token, at(14))).toBeNull();
  });

  it("deleteExpiredSessions removes only expired rows", async () => {
    const u = await makeUser();
    const old = await createSession(db(), { userId: u.id, now: at(-13) });
    const fresh = await createSession(db(), { userId: u.id, now: NOW });
    await deleteExpiredSessions(db(), NOW);
    expect(await rowFor(old.token)).toBeUndefined();
    expect(await rowFor(fresh.token)).toBeDefined();
  });
});
