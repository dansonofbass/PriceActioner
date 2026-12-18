import { api } from "./api";
import type { Intent } from "./types";
import type { AnalysisResponse } from "./analysis-snapshot";
import { isTimeframe, normalizeCandles } from "./public-market";
import { timestamp } from "./market-validation";

export async function analyzeOnServer(
  intent: Intent,
  signal?: AbortSignal,
): Promise<AnalysisResponse> {
  const data = await api<AnalysisResponse>("/analyze", {
    method: "POST",
    body: JSON.stringify(intent),
    signal,
  });
  const reference = timestamp(data.reference_at),
    completed = timestamp(data.completed_at);
  const primary = data.context?.analysis_plan?.primary_timeframe;
  if (typeof primary !== "string" || !isTimeframe(primary))
    throw new Error("Invalid analysis timeframe.");
  if (
    completed < reference ||
    reference > Date.now() + 60000 ||
    Date.parse(data.timestamp) !== reference ||
    !Number.isFinite(data.context?.current_price) ||
    data.context.current_price <= 0 ||
    !data.markets ||
    !data.markets["5m"] ||
    !data.markets[primary]
  )
    throw new Error("Incomplete analysis snapshot. Please retry.");
  for (const [frame, market] of Object.entries(data.markets)) {
    if (
      !isTimeframe(frame) ||
      !market ||
      market.timeframe !== frame ||
      !Array.isArray(market.candles)
    )
      throw new Error("Invalid analysis market data.");
    timestamp(market.fetched_at);
    market.candles = normalizeCandles(
      market.candles.map((c) => [
        c.timestamp,
        c.open,
        c.high,
        c.low,
        c.close,
        c.volume,
        c.close_timestamp,
      ]),
      market.fetched_at,
      frame,
    );
  }
  return data;
}
