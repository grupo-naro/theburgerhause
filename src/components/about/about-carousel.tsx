"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { AboutCard } from "@/lib/settings/about-defaults";
import { AboutIconSvg } from "./about-icons";

/** Auto-advance period, and how long a touch/drag keeps it still. */
const AUTOPLAY_MS = 5_000;
const TOUCH_PAUSE_MS = 8_000;

type Layout = { index: number; positions: number; scrollable: boolean };

/**
 * "Nosotros" cards as a carousel: 1 card on a phone, 2 on a tablet, 3 on a desktop. Native scroll-snap (swipe),
 * arrows and dots; when the cards do not fit it advances one card every 5 s and loops. It stays still while hovered,
 * focused or just touched, in a hidden tab, and when the visitor prefers reduced motion. Cards that fit: no controls.
 */
export function AboutCarousel({ cards }: { cards: AboutCard[] }) {
  const trackRef = useRef<HTMLUListElement>(null);
  const [layout, setLayout] = useState<Layout>({ index: 0, positions: 1, scrollable: false });
  const hovered = useRef(false);
  const focused = useRef(false);
  const touchedAt = useRef(0);

  /** Distance between two cards (card width + gap), and how many cards fit. */
  const measure = useCallback(() => {
    const track = trackRef.current;
    if (!track || track.children.length === 0) return null;
    const items = track.children as HTMLCollectionOf<HTMLElement>;
    const step = items.length > 1 ? items[1].offsetLeft - items[0].offsetLeft : items[0].offsetWidth;
    if (step <= 0) return null;
    const gap = step - items[0].offsetWidth;
    const perView = Math.max(1, Math.round((track.clientWidth + gap) / step));
    const maxIndex = Math.max(0, items.length - perView);
    return { track, step, maxIndex, index: Math.min(maxIndex, Math.round(track.scrollLeft / step)) };
  }, []);

  const sync = useCallback(() => {
    const m = measure();
    if (!m) return;
    const next = { index: m.index, positions: m.maxIndex + 1, scrollable: m.maxIndex > 0 };
    setLayout((l) => (l.index === next.index && l.positions === next.positions && l.scrollable === next.scrollable ? l : next));
  }, [measure]);

  const goTo = useCallback(
    (i: number) => {
      const m = measure();
      if (!m) return;
      const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      m.track.scrollTo({ left: Math.max(0, Math.min(m.maxIndex, i)) * m.step, behavior: reduce ? "auto" : "smooth" });
    },
    [measure],
  );
  const step = useCallback(
    (dir: 1 | -1) => {
      const m = measure();
      if (!m) return;
      if (dir === 1) goTo(m.index >= m.maxIndex ? 0 : m.index + 1);
      else goTo(m.index <= 0 ? m.maxIndex : m.index - 1);
    },
    [measure, goTo],
  );

  // Keep the dots and the controls in step with the scroll position and the width.
  useEffect(() => {
    const track = trackRef.current;
    if (!track) return;
    let frame = 0;
    const onScroll = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(sync);
    };
    const observer = new ResizeObserver(sync);
    observer.observe(track);
    track.addEventListener("scroll", onScroll, { passive: true });
    sync();
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      track.removeEventListener("scroll", onScroll);
    };
  }, [sync]);

  // Auto-advance.
  useEffect(() => {
    if (!layout.scrollable) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const timer = window.setInterval(() => {
      if (hovered.current || focused.current || document.hidden) return;
      if (Date.now() - touchedAt.current < TOUCH_PAUSE_MS) return;
      step(1);
    }, AUTOPLAY_MS);
    return () => window.clearInterval(timer);
  }, [layout.scrollable, step]);

  const control =
    "flex size-10 items-center justify-center rounded-full border border-line bg-surface text-brand-600 shadow-sm transition-colors hover:bg-brand-50";

  return (
    <div
      className="mt-8"
      onPointerEnter={(e) => {
        if (e.pointerType === "mouse") hovered.current = true;
      }}
      onPointerLeave={() => {
        hovered.current = false;
      }}
      onPointerDown={() => {
        touchedAt.current = Date.now();
      }}
      onFocus={() => {
        focused.current = true;
      }}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) focused.current = false;
      }}
    >
      <ul
        ref={trackRef}
        data-testid="about-track"
        aria-label="Nuestro equipo"
        className="no-scrollbar flex snap-x snap-mandatory gap-4 overflow-x-auto py-2"
        onTouchStart={() => {
          touchedAt.current = Date.now();
        }}
        onWheel={() => {
          touchedAt.current = Date.now();
        }}
      >
        {cards.map((card, i) => (
          <li
            key={i}
            data-testid="about-card"
            className="flex w-full shrink-0 snap-start flex-col items-center rounded-2xl border border-line bg-surface p-5 text-center shadow-sm sm:w-[calc((100%-1rem)/2)] lg:w-[calc((100%-2rem)/3)]"
          >
            <span className="flex size-14 items-center justify-center rounded-full bg-brand-600 text-white shadow-sm">
              <AboutIconSvg icon={card.icon} className="size-7" />
            </span>
            <h3 className="mt-3 font-display text-lg font-extrabold break-words text-ink">{card.title}</h3>
            {card.text.trim() && (
              <p className="mt-1.5 text-sm leading-relaxed break-words whitespace-pre-line text-ink-muted">{card.text}</p>
            )}
          </li>
        ))}
      </ul>
      {layout.scrollable && (
        <div className="mt-3 flex items-center justify-center gap-3">
          <button type="button" aria-label="Tarjeta anterior" className={control} onClick={() => step(-1)}>
            <Chevron className="size-5 rotate-180" />
          </button>
          <div className="flex items-center gap-1">
            {Array.from({ length: layout.positions }, (_, i) => (
              <button
                key={i}
                type="button"
                aria-label={`Ir a la tarjeta ${i + 1}`}
                aria-current={i === layout.index ? "true" : undefined}
                onClick={() => goTo(i)}
                className="flex size-6 items-center justify-center"
              >
                <span
                  className={`block h-2 rounded-full transition-all ${i === layout.index ? "w-5 bg-brand-600" : "w-2 bg-line"}`}
                />
              </button>
            ))}
          </div>
          <button type="button" aria-label="Tarjeta siguiente" className={control} onClick={() => step(1)}>
            <Chevron className="size-5" />
          </button>
        </div>
      )}
    </div>
  );
}

function Chevron({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false" className={className}>
      <path d="m9 6 6 6-6 6" />
    </svg>
  );
}
