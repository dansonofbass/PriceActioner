import { QueryClient, queryOptions } from "@tanstack/react-query";
import { fetchPublicMarket } from "./public-market";
import { fetchers, refreshIntervals, ProviderError } from "./market-overview";
import type { Timeframe } from "./public-market";
import { fetchLatestQuote } from "./quote-store";

export function createMarketQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        gcTime: 600000,
        retry: (attempt, error) =>
          attempt < 1 &&
          (error instanceof TypeError ||
            (error instanceof ProviderError &&
              error.transient &&
              error.status !== 429)),
        retryDelay: 1000,
        refetchIntervalInBackground: false,
      },
    },
  });
}

export function candleOptions(timeframe: Timeframe) {
  return queryOptions({
    queryKey: ["market", "BTCUSDT", "candles", timeframe],
    queryFn: ({ signal }) => fetchPublicMarket(timeframe, signal),
    staleTime: 5000,
    refetchInterval: 5000,
  });
}

// Shared by live observers and explicit snapshot collection.
export const overviewOptions = {
  book: queryOptions({
    queryKey: ["market", "BTCUSDT", "order-book"],
    queryFn: ({ signal }) => fetchers.book(signal),
    staleTime: refreshIntervals.book,
    refetchInterval: refreshIntervals.book,
  }),
  fundamentals: queryOptions({
    queryKey: ["market", "BTC", "fundamentals"],
    queryFn: ({ signal }) => fetchers.fundamentals(signal),
    staleTime: refreshIntervals.fundamentals,
    refetchInterval: refreshIntervals.fundamentals,
  }),
  derivatives: queryOptions({
    queryKey: ["market", "BTCUSDT", "derivatives"],
    queryFn: ({ signal }) => fetchers.derivatives(signal),
    staleTime: refreshIntervals.derivatives,
    refetchInterval: refreshIntervals.derivatives,
  }),
  fear: queryOptions({
    queryKey: ["market", "BTC", "sentiment"],
    queryFn: ({ signal }) => fetchers.fear(signal),
    staleTime: refreshIntervals.fear,
    refetchInterval: refreshIntervals.fear,
  }),
  technical: queryOptions({
    queryKey: ["market", "BTCUSDT", "technical"],
    queryFn: ({ signal }) => fetchers.technical(signal),
    staleTime: refreshIntervals.technical,
    refetchInterval: refreshIntervals.technical,
  }),
};

export const quoteOptions = queryOptions({
  queryKey: ["market", "BTCUSDT", "quote"],
  queryFn: ({ signal }) => fetchLatestQuote(signal),
  staleTime: 5000,
});
