import type { ReactNode } from "react";
import type { AboutIcon } from "@/lib/settings/about-defaults";

/** One line icon per "Nosotros" card icon (same stroke style as the store's icons). Decorative: the title says it. */
const PATHS: Record<AboutIcon, ReactNode> = {
  team: (
    <>
      <circle cx="12" cy="8" r="3" />
      <path d="M6.5 19a5.5 5.5 0 0 1 11 0" />
      <circle cx="5" cy="10" r="2" />
      <path d="M1.5 18a3.5 3.5 0 0 1 4.5-3.4" />
      <circle cx="19" cy="10" r="2" />
      <path d="M22.5 18a3.5 3.5 0 0 0-4.5-3.4" />
    </>
  ),
  chef: (
    <>
      <path d="M7 14.5a4 4 0 1 1 1.8-7.6 4 4 0 0 1 6.4 0A4 4 0 1 1 17 14.5" />
      <path d="M7 14.5V20h10v-5.5" />
      <path d="M7 17h10" />
    </>
  ),
  moto: (
    <>
      <circle cx="5.5" cy="16.5" r="3" />
      <circle cx="18.5" cy="16.5" r="3" />
      <path d="M5.5 16.5 9 11h5l2.5 5.5" />
      <path d="M14 11l-1-3h2.5M16.5 16.5H10" />
      <path d="M18.5 16.5 16 8.5h2" />
    </>
  ),
  admin: (
    <>
      <path d="M4 14v-2a8 8 0 0 1 16 0v2" />
      <rect x="3" y="13" width="4" height="6" rx="1.5" />
      <rect x="17" y="13" width="4" height="6" rx="1.5" />
      <path d="M19 19a3 3 0 0 1-3 3h-3" />
    </>
  ),
  heart: <path d="M12 20s-7.5-4.6-7.5-10A4.3 4.3 0 0 1 12 7.4 4.3 4.3 0 0 1 19.5 10c0 5.4-7.5 10-7.5 10Z" />,
  star: <path d="m12 3.5 2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8L3.5 9.7l5.9-.9Z" />,
};

export function AboutIconSvg({ icon, className }: { icon: AboutIcon; className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      className={className}
    >
      {PATHS[icon]}
    </svg>
  );
}
