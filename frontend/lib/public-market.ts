import type { Candle, Market } from "./types";
import { numeric, timestamp, ProviderError } from "./market-validation";

export const timeframes = ["5m", "15m", "1h", "4h", "1d", "1w"] as const;
export type Timeframe = (typeof timeframes)[number];
export const candleIntervals: Record<Timeframe, number> = {
  "5m": 300000,
  "15m": 900000,
  "1h": 3600000,
  "4h": 14400000,
  "1d": 86400000,
  "1w": 604800000,
};
export function isTimeframe(value: string): value is Timeframe {
  return timeframes.some((frame) => frame === value);
}
export function normalizeCandles(
  raw: unknown,
  now = Date.now(),
  timeframe?: Timeframe,
): Candle[] {
  if (!Array.isArray(raw) || !raw.length)
    throw new Error("Binance returned no candles.");
  let previous = -1;
  return raw.map((row: unknown) => {
    if (!Array.isArray(row) || row.length < 7)
      throw new Error("Invalid market data.");
    const [open, high, low, close, volume] = row.slice(1, 6).map(numeric);
    const opened = timestamp(row[0]),
      close_timestamp = timestamp(row[6]);
    if (
      open === null ||
      high === null ||
      low === null ||
      close === null ||
      volume === null ||
      opened <= previous ||
      close_timestamp < opened ||
      Math.min(open, close, low) <= 0 ||
      volume < 0 ||
      high < Math.max(open, close) ||
      low > Math.min(open, close)
    )
      throw new Error("Invalid candle data.");
    if (timeframe) {
      const interval = candleIntervals[timeframe],
        anchor = timeframe === "1w" ? Date.UTC(1970, 0, 5) : 0;
      if (
        (opened - anchor) % interval !== 0 ||
        close_timestamp - opened !== interval - 1 ||
        (previous >= 0 && opened - previous !== interval)
      )
        throw new Error("Missing or misaligned market candles.");
    }
    previous = opened;
    return {
      timestamp: opened,
      open,
      high,
      low,
      close,
      volume,
      close_timestamp,
      closed: close_timestamp < now,
    };
  });
}
export async function fetchPublicMarket(
  timeframe: string,
  signal?: AbortSignal,
): Promise<Market> {
  if (!isTimeframe(timeframe)) throw new Error("Unsupported timeframe.");
  const controller = new AbortController();
  const abort = () => controller.abort();
  if (signal?.aborted) controller.abort();
  signal?.addEventListener("abort", abort, { once: true });
  const timer = setTimeout(abort, 15000);
  try {
    const query = new URLSearchParams({
      symbol: "BTCUSDT",
      interval: timeframe,
      limit: "500",
    });
    // No private API, cookies, account credentials, Redis or Python service.
    const response = await fetch(
      `https://data-api.binance.vision/api/v3/klines?${query}`,
      {
        signal: controller.signal,
        credentials: "omit",
        cache: "no-store",
      },
    );
    if (!response.ok)
      throw new ProviderError(
        `Binance market data unavailable (HTTP ${response.status}).`,
        response.status,
      );
    const raw: unknown = await response.json();
    const fetched_at = Date.now();
    const candles = normalizeCandles(raw, fetched_at, timeframe);
    if (candles.at(-1)!.timestamp > fetched_at + 60000)
      throw new Error("Binance returned future candle data.");
    if (candles.at(-1)!.close_timestamp < fetched_at - 60000)
      throw new Error(
        "Binance returned an outdated candle snapshot. Refresh when the connection is restored.",
      );
    return { candles, fetched_at, timeframe, status: "LIVE" };
  } catch (error) {
    if (signal?.aborted) throw error;
    if (controller.signal.aborted)
      throw new ProviderError(
        "Market request timed out. Retry the connection to Binance.",
        408,
      );
    if (error instanceof TypeError)
      throw new TypeError(
        "Cannot reach Binance public data from this network. Check your connection and retry.",
      );
    throw error;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", abort);
  }
}
