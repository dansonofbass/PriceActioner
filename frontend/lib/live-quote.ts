"use client";
import {
  createContext,
  createElement,
  useContext,
  useEffect,
  useMemo,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import type { QuoteStore, QuoteState } from "./quote-store";

const QuoteContext = createContext<{
  store: QuoteStore;
  captured?: QuoteState;
} | null>(null);

export function QuoteProvider({
  store,
  enabled,
  captured,
  children,
}: {
  store: QuoteStore;
  enabled: boolean;
  captured?: QuoteState;
  children: ReactNode;
}) {
  useEffect(() => {
    if (enabled) store.start();
    else store.stop();
    return store.stop;
  }, [store, enabled]);
  const value = useMemo(() => ({ store, captured }), [store, captured]);
  return createElement(QuoteContext.Provider, { value }, children);
}

export function useLiveQuote() {
  const context = useContext(QuoteContext);
  if (!context) throw new Error("Live quotes need a public market provider.");
  const { store, captured } = context;
  return useSyncExternalStore(
    store.subscribe,
    captured ? () => captured : store.getSnapshot,
    store.getServerSnapshot,
  );
}
