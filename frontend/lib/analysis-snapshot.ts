import type { QueryClient, FetchQueryOptions } from "@tanstack/react-query";
import { overviewOptions, quoteOptions } from "./market-queries";
import { analyzeOnServer } from "./remote-analysis";
import type { Feed, Overview } from "./use-market-overview";
import type {
  Intent,
  Market,
  Result,
  StandaloneIntent,
  Risk,
  Assessment,
} from "./types";
import type { Timeframe } from "./public-market";
import type { QuoteState } from "./quote-store";
import type { Technical } from "./market-overview";

export type AnalysisResponse = Result & {
  risk: Risk;
  assessment: Assessment;
  scenarios: string[];
  markets: Partial<Record<Timeframe, Market>>;
  reference_at: number;
  completed_at: number;
  technical: Technical | null;
  technical_error?: string;
};
export type AnalysisSnapshot = {
  result: Result;
  intent: StandaloneIntent;
  markets: Partial<Record<Timeframe, Market>>;
  overview: Overview;
  referenceAt: number;
  completedAt: number;
  collectedAt: number;
  quote: QuoteState;
};

export function freezeSnapshot<T>(value: T): T {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    Object.values(value).forEach(freezeSnapshot);
    Object.freeze(value);
  }
  return value;
}

function captureIntent(intent: Intent): StandaloneIntent {
  const { action, risk_profile, priority } = intent;
  if (
    (action !== "buy" &&
      action !== "sell" &&
      action !== "hold" &&
      action !== "wait") ||
    (risk_profile !== "conservative" &&
      risk_profile !== "balanced" &&
      risk_profile !== "aggressive") ||
    (priority !== "avoid_bad_entry" &&
      priority !== "catch_trend_early" &&
      priority !== "balanced")
  )
    throw new Error("Invalid plan. Check the form fields.");
  return { ...intent, action, risk_profile, priority };
}

async function collectFeed<T>(
  client: QueryClient,
  options: FetchQueryOptions<T, Error, T, string[]>,
  signal: AbortSignal,
  current: (data: T) => boolean,
): Promise<Feed<T>> {
  signal.throwIfAborted();
  try {
    const cached = client.getQueryData<T>(options.queryKey);
    const data = await client.fetchQuery(
      cached && !current(cached) ? { ...options, staleTime: 0 } : options,
    );
    signal.throwIfAborted();
    if (!current(data))
      throw new Error(
        "Provider data is delayed. Last successful snapshot shown.",
      );
    return {
      data,
      received:
        client.getQueryState(options.queryKey)?.dataUpdatedAt ?? Date.now(),
      error: "",
      loading: false,
    };
  } catch (error) {
    signal.throwIfAborted();
    const state = client.getQueryState<T>(options.queryKey);
    return {
      data: state?.data ?? null,
      received: state?.dataUpdatedAt || null,
      error:
        error instanceof Error
          ? error.message
          : "Data unavailable at analysis time.",
      loading: false,
    };
  }
}

export async function collectSnapshot(
  client: QueryClient,
  intent: Intent,
  quote: QuoteState,
  requestSignal: AbortSignal,
): Promise<AnalysisSnapshot> {
  const signal = AbortSignal.any([requestSignal, AbortSignal.timeout(60000)]);
  const capturedIntent = captureIntent(intent);
  const cancel = () => {
    void client.cancelQueries({ queryKey: ["market"] });
  };
  signal.addEventListener("abort", cancel, { once: true });
  try {
    // Cancel live work before explicit collection so it cannot finish over this report.
    await client.cancelQueries({ queryKey: ["market"] });
    signal.throwIfAborted();
    const [response, book, fundamentals, derivatives, fear, trade] =
      await Promise.all([
        analyzeOnServer(capturedIntent, signal),
        collectFeed(
          client,
          overviewOptions.book,
          signal,
          (data) => Date.now() - data.time <= 15000,
        ),
        collectFeed(
          client,
          overviewOptions.fundamentals,
          signal,
          (data) => Date.now() - data.time <= 900000,
        ),
        collectFeed(
          client,
          overviewOptions.derivatives,
          signal,
          (data) =>
            Date.now() - (data.interestTime ?? data.fundingTime ?? 0) <= 90000,
        ),
        collectFeed(
          client,
          overviewOptions.fear,
          signal,
          (data) => Date.now() - data.time <= 172800000,
        ),
        collectFeed(
          client,
          quoteOptions,
          signal,
          (data) => Date.now() - data.time <= 15000,
        ),
      ]);
    signal.throwIfAborted();
    const {
      markets,
      reference_at: referenceAt,
      completed_at: serverCompleted,
      technical: independent,
      technical_error: technicalError,
      ...result
    } = response;
    const completedAt = serverCompleted;
    const collectedAt = Date.now();
    // Snapshot technical inputs are the actual report inputs, never a second calculation.
    const technical: Overview["technical"] = {
      data: independent,
      error:
        technicalError ??
        (independent ? "" : "Market direction needs fresh Binance candles."),
      loading: false,
      received: serverCompleted,
    };
    const latestQuote = trade.data ?? quote.quote;
    const capturedQuote = {
      quote: latestQuote,
      stale:
        !latestQuote || !!trade.error || collectedAt - latestQuote.time > 15000,
    };
    return freezeSnapshot(
      structuredClone({
        result,
        intent: capturedIntent,
        markets,
        overview: {
          book,
          fundamentals,
          derivatives,
          fear,
          technical,
          now: collectedAt,
        },
        referenceAt,
        completedAt,
        collectedAt,
        quote: capturedQuote,
      }),
    );
  } catch (error) {
    if (!signal.aborted) cancel();
    throw error;
  } finally {
    signal.removeEventListener("abort", cancel);
  }
}
