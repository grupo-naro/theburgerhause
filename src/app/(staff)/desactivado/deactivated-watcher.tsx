"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

/** How often the blocked screen asks again (a reactivated user gets in within this time, without logging in). */
export const DEACTIVATED_RECHECK_MS = 10_000;

/** Re-renders the page on the server every few seconds: once the user is active again, the page sends them home. */
export function DeactivatedWatcher() {
  const router = useRouter();
  useEffect(() => {
    const id = window.setInterval(() => router.refresh(), DEACTIVATED_RECHECK_MS);
    return () => window.clearInterval(id);
  }, [router]);
  return null;
}
