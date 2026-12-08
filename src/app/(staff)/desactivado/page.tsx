import Image from "next/image";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { LogoutButton } from "@/components/logout-button";
import { roleHome } from "@/lib/auth/login";
import { getDeactivatedSessionUser, getSession } from "@/lib/auth/session";
import { DeactivatedWatcher } from "./deactivated-watcher";

export const metadata = { title: "Usuario desactivado · The Burger House 828" };

/**
 * Where a DEACTIVATED user's open session lands (deactivation does not sign anyone out). It authorizes nothing: the
 * user only sees the message. It checks again every few seconds and, once the admin turns the user back on, sends them
 * straight to their panel (same session, same station). No live session at all -> /login.
 */
async function Deactivated() {
  const session = await getSession();
  if (session) redirect(roleHome(session.user.role));
  const user = await getDeactivatedSessionUser();
  if (!user) redirect("/login");
  return (
    <>
      <div role="alert" data-testid="deactivated" className="flex flex-col gap-2 rounded-2xl border-2 border-state-error bg-red-50 px-5 py-4 text-center">
        <p className="font-display text-2xl font-extrabold text-ink">Tu usuario se encuentra desactivado</p>
        <p className="text-base text-ink">
          {user.name}, por ahora no podés usar el sistema. Cuando el administrador active tu usuario, esta pantalla se abre sola.
        </p>
      </div>
      <DeactivatedWatcher />
      <LogoutButton />
    </>
  );
}

export default function DesactivadoPage() {
  return (
    <main className="mx-auto flex w-full max-w-md flex-col items-center gap-6 px-4 py-10">
      <Image src="/brand/logo-512.webp" alt="The Burger House 828" width={120} height={120} priority />
      <Suspense fallback={<p>Cargando…</p>}>
        <Deactivated />
      </Suspense>
    </main>
  );
}
