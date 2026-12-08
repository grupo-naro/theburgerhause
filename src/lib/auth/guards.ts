import { redirect } from "next/navigation";
import { roleHome } from "@/lib/auth/login";
import type { AuthSession, Role } from "@/lib/auth/roles";
import { getDeactivatedSessionUser, getSession } from "@/lib/auth/session";

function withNext(base: string, next?: string): string {
  return next ? `${base}?next=${encodeURIComponent(next)}` : base;
}

/** Where a request without a valid session goes: a deactivated user's live session to /desactivado, anyone else to /login. */
export async function redirectSignedOut(next?: string): Promise<never> {
  await redirectIfDeactivated();
  redirect(withNext("/login", next));
}

/**
 * /login runs this first: a browser still holding a DEACTIVATED user's live session (e.g. an action of that user was
 * refused and sent here) goes to the "desactivado" message instead of the login form.
 */
export async function redirectIfDeactivated(): Promise<void> {
  if (await getDeactivatedSessionUser()) redirect("/desactivado");
}

/**
 * Page-level guard (the real check; the proxy is only optimistic). No session ->
 * /login; wrong role -> that role's home. Uses redirect() rather than forbidden():
 * forbidden() is still experimental (needs experimental.authInterrupts).
 */
export async function requireSessionOrRedirect(roles: Role[], next?: string): Promise<AuthSession> {
  const session = await getSession();
  if (!session) return redirectSignedOut(next);
  if (!roles.includes(session.user.role)) redirect(roleHome(session.user.role));
  return session;
}

/** Terminals must know their station; send them to pick one if the session has none. */
export function requireStationOrRedirect(session: AuthSession, next?: string): number {
  if (session.stationId === null) redirect(withNext("/estacion", next));
  return session.stationId;
}
