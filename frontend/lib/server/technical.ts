import "server-only";
import { fetchPublicMarket } from "../public-market";
import { measureMarkets, buildTechnicalOverview } from "./analysis";
import type { Market } from "../types";
import type { Technical } from "../market-overview";
export async function fetchTechnical(signal?: AbortSignal): Promise<Technical> {
  const frames = ["1h", "4h", "1d"],
    time = Date.now();
  const responses = await Promise.allSettled(
    frames.map((tf) => fetchPublicMarket(tf, signal)),
  );
  signal?.throwIfAborted();
  const markets: Record<string, Market> = {};
  responses.forEach((r, i) => {
    if (r.status === "fulfilled") markets[frames[i]] = r.value;
  });
  const overview = buildTechnicalOverview(measureMarkets(markets, time), time);
  if (!overview)
    throw new Error("Market direction needs fresh Binance candles.");
  return overview;
}
