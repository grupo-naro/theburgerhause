"use server";

import { getDb } from "@/db/client";
import { GENERIC_ACTION_ERROR } from "@/lib/admin/action-helpers";
import { authorizeAdmin, type ActionState } from "@/lib/menu/action-state";
import { aboutFromForm, saveAbout } from "@/lib/settings/about";
import { invalidateAbout } from "@/lib/settings/cache";

/** Thin wrapper: authorize -> parse FormData -> core (zod inside) -> refresh the store. No `values` echo: the form is controlled. */
export async function saveAboutAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const auth = await authorizeAdmin();
  if ("state" in auth) return auth.state;
  let result;
  try {
    result = await saveAbout(getDb(), aboutFromForm(fd));
  } catch {
    return { error: GENERIC_ACTION_ERROR };
  }
  if (!result.ok) return { error: result.error ?? "Revisá los campos marcados.", fieldErrors: result.fieldErrors };
  invalidateAbout();
  return { message: "Nosotros guardado" };
}
