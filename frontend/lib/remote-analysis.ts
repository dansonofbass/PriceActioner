import { api } from "./api";
import type { Intent } from "./types";
import type { AnalysisResponse } from "./analysis-snapshot";
import { isTimeframe, normalizeCandles } from "./public-market";
import { timestamp } from "./market-validation";
import { validateAnalysisResponse } from "./analysis-response";

export async function analyzeOnServer(
  intent: Intent,
  signal?: AbortSignal,
): Promise<AnalysisResponse> {
  const deadline = AbortSignal.timeout(55000);
  const data = await api<unknown>("/analyze", {
    method: "POST",
    body: JSON.stringify(intent),
    signal: signal ? AbortSignal.any([signal, deadline]) : deadline,
  });
  validateAnalysisResponse(data, intent);
  const reference = data.reference_at;
  const primary = data.context.analysis_plan.primary_timeframe;
  if (!isTimeframe(primary)) throw new Error("Invalid analysis timeframe.");
  if (!data.markets || !data.markets["5m"] || !data.markets[primary])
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
    if (market.fetched_at < reference || market.fetched_at > data.completed_at)
      throw new Error("Invalid market collection timestamp. Please retry.");
    market.candles = normalizeCandles(
      market.candles.map((c) => {
        if (!c || typeof c !== "object")
          throw new Error("Invalid analysis candle data. Please retry.");
        return [
          c.timestamp,
          c.open,
          c.high,
          c.low,
          c.close,
          c.volume,
          c.close_timestamp,
        ];
      }),
      market.fetched_at,
      frame,
    );
    const latest = market.candles.at(-1);
    if (
      !latest ||
      latest.timestamp > reference + 60000 ||
      latest.close_timestamp < reference - 60000
    )
      throw new Error(
        "Captured market data is stale or ahead of the analysis cutoff. Please retry.",
      );
  }
  for (const frame of ["5m", primary] as const) {
    const market = data.markets[frame];
    if (!market)
      throw new Error(
        "Required analysis market data is missing. Please retry.",
      );
    const closed = market.candles.filter((c) => c.close_timestamp < reference);
    if (closed.length < 205)
      throw new Error(
        "Required closed-candle analysis data is incomplete. Please retry.",
      );
    if (frame === "5m" && closed.at(-1)?.close !== data.context.current_price)
      throw new Error(
        "Analysis reference price does not match its captured candles. Please retry.",
      );
  }
  if (data.risk.reference_price !== data.context.current_price)
    throw new Error("Invalid analysis risk reference price. Please retry.");
  return data;
}
