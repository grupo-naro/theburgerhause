import { eq, sql } from "drizzle-orm";
import type { Db, DbTransaction } from "@/db/client";
import * as s from "@/db/schema";
import { UNEXPECTED, type Result } from "@/lib/menu/admin";
import { DEFAULT_ABOUT, MAX_ABOUT_CARDS, type About, type AboutCard } from "./about-defaults";
import { aboutCardSchema, aboutInputSchema } from "./about-schemas";

/** "Nosotros": ONE `settings` row (key `about`), always written whole. No next/* imports. */

export const ABOUT_KEY = "about";

type Conn = Db | DbTransaction;

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** A missing or malformed value -> the defaults; invalid cards are dropped and the list is cut at the maximum. */
export function parseAbout(value: unknown): About {
  if (!isObject(value)) return DEFAULT_ABOUT;
  const { enabled, title, text, cards } = value;
  if (typeof enabled !== "boolean" || typeof title !== "string" || typeof text !== "string" || !Array.isArray(cards)) {
    return DEFAULT_ABOUT;
  }
  const valid = cards.flatMap((c): AboutCard[] => {
    const r = aboutCardSchema.safeParse(c);
    return r.success ? [r.data] : [];
  });
  return { enabled, title, text, cards: valid.slice(0, MAX_ABOUT_CARDS) };
}

export async function getAbout(db: Conn): Promise<About> {
  // Read as TEXT and parse here (Drizzle's jsonb decoder double-parses values the driver already parsed).
  const [row] = await db
    .select({ value: sql<string>`${s.settings.value}::text` })
    .from(s.settings)
    .where(eq(s.settings.key, ABOUT_KEY));
  if (!row) return DEFAULT_ABOUT;
  try {
    return parseAbout(JSON.parse(row.value));
  } catch {
    return DEFAULT_ABOUT;
  }
}

/** First message per full path (`title`, `cards`, `cards.0.title`…), so each card field gets its own error. */
function fieldErrors(issues: { path: PropertyKey[]; message: string }[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const i of issues) out[i.path.map(String).join(".") || "form"] ??= i.message;
  return out;
}

export async function saveAbout(db: Conn, input: unknown): Promise<Result<null>> {
  const parsed = aboutInputSchema.safeParse(input);
  if (!parsed.success) return { ok: false, fieldErrors: fieldErrors(parsed.error.issues) };
  try {
    await db
      .insert(s.settings)
      .values({ key: ABOUT_KEY, value: parsed.data })
      .onConflictDoUpdate({ target: s.settings.key, set: { value: parsed.data } });
    return { ok: true, data: null };
  } catch {
    console.error("[about] saveAbout failed");
    return { ok: false, error: UNEXPECTED };
  }
}

/** The admin form sends the cards as one JSON field; a missing or broken one fails validation on `cards`. */
export function aboutFromForm(fd: FormData): unknown {
  const str = (k: string) => {
    const v = fd.get(k);
    return typeof v === "string" ? v : "";
  };
  let cards: unknown = null;
  try {
    cards = JSON.parse(str("cards"));
  } catch {
    cards = null;
  }
  return { enabled: fd.has("enabled"), title: str("title"), text: str("text"), cards };
}
