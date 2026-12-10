"use client";

import { createContext, useContext, useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import { DEFAULT_CLOSED_MESSAGE } from "@/lib/settings/closed-message";

/**
 * "Are we taking orders?" for client code (Task 4.2 disables add-to-cart with
 * it). The flag is read UNCACHED on the server inside a Suspense hole
 * (ClosedBanner), so it reaches the client through a tiny external store:
 * the provider lives in the prerendered shell, the banner reports into it
 * (together with the message the admin wrote in Ajustes for a paused store).
 */
type Store = {
  get: () => boolean;
  getMessage: () => string;
  set: (open: boolean, message?: string) => void;
  subscribe: (cb: () => void) => () => void;
};

function createStore(): Store {
  let open = true;
  let message = DEFAULT_CLOSED_MESSAGE;
  const subs = new Set<() => void>();
  return {
    get: () => open,
    getMessage: () => message,
    set: (next, nextMessage = DEFAULT_CLOSED_MESSAGE) => {
      if (next === open && nextMessage === message) return;
      open = next;
      message = nextMessage;
      subs.forEach((cb) => cb());
    },
    subscribe: (cb) => {
      subs.add(cb);
      return () => void subs.delete(cb);
    },
  };
}

const StoreStatusContext = createContext<Store | null>(null);

export function StoreStatusProvider({ children }: { children: ReactNode }) {
  const [store] = useState(createStore);
  return <StoreStatusContext.Provider value={store}>{children}</StoreStatusContext.Provider>;
}

const noopSubscribe = () => () => {};

/** `true` while orders are accepted (also the optimistic default before the flag streams in). */
export function useOrdersOpen(): boolean {
  const store = useContext(StoreStatusContext);
  return useSyncExternalStore(
    store?.subscribe ?? noopSubscribe,
    store?.get ?? (() => true),
    () => true,
  );
}

/** The message to show while orders are paused (the admin's text from Ajustes, or the default). */
export function useClosedMessage(): string {
  const store = useContext(StoreStatusContext);
  const fallback = () => DEFAULT_CLOSED_MESSAGE;
  return useSyncExternalStore(store?.subscribe ?? noopSubscribe, store?.getMessage ?? fallback, fallback);
}

/** Used by the closed notice: tells the provider orders are paused (and with which message) while it is mounted. */
export function useReportOrdersClosed(message: string): void {
  const store = useContext(StoreStatusContext);
  useEffect(() => {
    store?.set(false, message);
    return () => store?.set(true);
  }, [store, message]);
}
