"use client";
import { useEffect, useMemo, useState } from "react";
import { useQuery, type UseQueryResult } from "@tanstack/react-query";
import { fetchers } from "./market-overview";
import { overviewOptions } from "./market-queries";
import type {
  OrderBook,
  Fundamentals,
  Derivatives,
  Fear,
  Technical,
} from "./market-overview";

export type Feed<T> = {
  data: T | null;
  error: string;
  loading: boolean;
  received: number | null;
};
export type Overview = {
  book: Feed<OrderBook>;
  fundamentals: Feed<Fundamentals>;
  derivatives: Feed<Derivatives>;
  fear: Feed<Fear>;
  technical: Feed<Technical>;
  now: number;
};

function useFeed<T>(query: UseQueryResult<T>): Feed<T> {
  const { data, error, isPending, dataUpdatedAt } = query;
  return useMemo(
    () => ({
      data: data ?? null,
      error: error?.message ?? "",
      loading: isPending,
      received: dataUpdatedAt || null,
    }),
    [data, error, isPending, dataUpdatedAt],
  );
}

export function usePageVisible() {
  const [visible, setVisible] = useState(true);
  useEffect(() => {
    const update = () => setVisible(document.visibilityState !== "hidden");
    update();
    document.addEventListener("visibilitychange", update);
    return () => document.removeEventListener("visibilitychange", update);
  }, []);
  return visible;
}

export function useMarketOverview(enabled = true): Overview {
  const book = useFeed(useQuery({ ...overviewOptions.book, enabled }));
  const fundamentals = useFeed(
    useQuery({ ...overviewOptions.fundamentals, enabled }),
  );
  const derivatives = useFeed(
    useQuery({ ...overviewOptions.derivatives, enabled }),
  );
  const fear = useFeed(useQuery({ ...overviewOptions.fear, enabled }));
  const technical = useFeed(
    useQuery({ ...overviewOptions.technical, enabled }),
  );
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!enabled) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 5000);
    return () => clearInterval(timer);
  }, [enabled]);
  return useMemo(
    () => ({ book, fundamentals, derivatives, fear, technical, now }),
    [book, fundamentals, derivatives, fear, technical, now],
  );
}

// Retained for callers outside the query-backed workspace. No polling or local cache.
export async function captureOverview(
  current: Overview,
  signal: AbortSignal,
): Promise<Overview> {
  async function settled<T>(
    feed: Feed<T>,
    fetcher: (signal?: AbortSignal) => Promise<T>,
    maxAge: number,
  ): Promise<Feed<T>> {
    signal.throwIfAborted();
    if (
      feed.data &&
      !feed.error &&
      feed.received &&
      Date.now() - feed.received < maxAge
    )
      return feed;
    try {
      return {
        data: await fetcher(signal),
        error: "",
        loading: false,
        received: Date.now(),
      };
    } catch (error) {
      signal.throwIfAborted();
      return {
        ...feed,
        loading: false,
        error:
          error instanceof Error
            ? error.message
            : "Data unavailable at analysis time.",
      };
    }
  }
  const [book, fundamentals, derivatives, fear] = await Promise.all([
    settled(current.book, fetchers.book, 5000),
    settled(current.fundamentals, fetchers.fundamentals, 300000),
    settled(current.derivatives, fetchers.derivatives, 30000),
    settled(current.fear, fetchers.fear, 300000),
  ]);
  return { ...current, book, fundamentals, derivatives, fear, now: Date.now() };
}
