"use client";

import { useEffect, useState } from "react";
import { buildTitle } from "@/lib/caja/title";

const FLASH_INTERVAL_MS = 1000;

/**
 * Keeps `document.title` at `(N) Caja`; while `alert` is on it alternates with `¡Nuevo pedido!`.
 * (When the page is unmounted the previous title is restored.)
 */
export function useDocumentTitle(pending: number, alert: boolean, base?: string, enabled = true): void {
  const [phase, setPhase] = useState(false);

  useEffect(() => {
    if (!enabled) return;
    const previous = document.title;
    return () => {
      document.title = previous;
    };
  }, [enabled]);

  useEffect(() => {
    if (!alert || !enabled) return;
    const id = window.setInterval(() => setPhase((p) => !p), FLASH_INTERVAL_MS);
    return () => window.clearInterval(id);
  }, [alert, enabled]);

  useEffect(() => {
    if (!enabled) return;
    const want = buildTitle({ pending, alert: alert && phase, base });
    document.title = want;
    // After a client navigation Next can write the page's metadata title AFTER this effect ran, wiping the "(N)":
    // put ours back whenever something else changes the <title>.
    const observer = new MutationObserver(() => {
      if (document.title !== want) document.title = want;
    });
    observer.observe(document.head, { childList: true, subtree: true, characterData: true });
    return () => observer.disconnect();
  }, [pending, alert, phase, base, enabled]);
}
