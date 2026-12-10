import { getPublicAbout } from "@/lib/menu/queries";
import { isAboutVisible } from "@/lib/settings/about-defaults";
import { AboutIconSvg } from "./about-icons";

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
      {about.cards.length > 0 && (
        <ul className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {about.cards.map((card, i) => (
            <li
              key={i}
              data-testid="about-card"
              className="flex flex-col items-center rounded-2xl border border-line bg-surface p-5 text-center shadow-sm"
            >
              <span className="flex size-14 items-center justify-center rounded-full bg-brand-600 text-white shadow-sm">
                <AboutIconSvg icon={card.icon} className="size-7" />
              </span>
              <h3 className="mt-3 font-display text-lg font-extrabold text-ink break-words">{card.title}</h3>
              {card.text.trim() && (
                <p className="mt-1.5 whitespace-pre-line break-words text-sm leading-relaxed text-ink-muted">{card.text}</p>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
