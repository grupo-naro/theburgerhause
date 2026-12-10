import { getPublicAbout } from "@/lib/menu/queries";
import { isAboutVisible } from "@/lib/settings/about-defaults";
import { AboutCarousel } from "./about-carousel";

/** "Nosotros": closes the menu, before the footer. Edited by the admin at /admin/nosotros (cached, settings tag). */
export async function AboutSection() {
  const about = await getPublicAbout();
  if (!isAboutVisible(about)) return null;
  return (
    <section aria-labelledby="about-title" data-testid="about-section" className="mx-auto mt-12 max-w-[1100px] px-4">
      <div className="text-center">
        <h2 id="about-title" className="font-display text-3xl font-extrabold text-brand-600 break-words">
          {about.title}
        </h2>
        <span aria-hidden="true" className="mx-auto mt-3 block h-1 w-12 rounded-full bg-cheddar-400" />
        {about.text.trim() && (
          <p className="mx-auto mt-4 max-w-2xl whitespace-pre-line break-words text-base leading-relaxed text-ink-muted">
            {about.text}
          </p>
        )}
      </div>
      {about.cards.length > 0 && <AboutCarousel cards={about.cards} />}
    </section>
  );
}
