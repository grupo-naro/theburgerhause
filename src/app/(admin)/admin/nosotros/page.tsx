import { getDb } from "@/db/client";
import { requireSessionOrRedirect } from "@/lib/auth/guards";
import { getAbout } from "@/lib/settings/about";
import { AboutForm } from "./_components/about-form";

export const metadata = { title: "Nosotros · Administración" };

export default async function AdminAboutPage() {
  await requireSessionOrRedirect(["admin"], "/admin/nosotros");
  const about = await getAbout(getDb());
  return (
    <section className="flex flex-col gap-5">
      <h1 className="font-display text-3xl font-extrabold text-brand-600">Nosotros</h1>
      <p className="text-sm text-ink-muted">Lo que ve el cliente al final del menú: quiénes son y el equipo del local.</p>
      <AboutForm initial={about} />
    </section>
  );
}
