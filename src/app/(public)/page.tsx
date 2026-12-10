import type { Metadata } from "next";
import { Suspense } from "react";
import { AboutSection } from "@/components/about/about-section";
import { MenuContent } from "@/components/menu/menu-content";

export const metadata: Metadata = {
  title: "The Burger House 828 — Pedí online",
  description:
    "Mirá la carta de The Burger House 828, armá tu hamburguesa a tu gusto y hacé tu pedido online para retirar o recibir en tu casa.",
};

/** The menu comes from the layout's MenuProvider (no second fetch); "Nosotros" closes it, before the footer. */
export default function HomePage() {
  return (
    <>
      <MenuContent />
      <Suspense fallback={null}>
        <AboutSection />
      </Suspense>
    </>
  );
}
