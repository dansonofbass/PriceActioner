const ts = require("typescript");
const fs = require("node:fs");
const Module = require("node:module");
require.extensions[".ts"] = (module, file) =>
  module._compile(
    ts.transpileModule(fs.readFileSync(file, "utf8"), {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
    }).outputText,
    file,
  );
const load = Module._load;
Module._load = function (id, ...args) {
  return id === "server-only" ? {} : load.call(this, id, ...args);
};
const {
  buildAnalysis,
  measureMarkets,
  buildTechnicalOverview,
} = require("../../lib/server/analysis.ts");
const { calculateRisk } = require("../../lib/server/risk.ts");
const now = Date.UTC(2026, 11, 19, 12);
const intervals = {
  "5m": 300000,
  "15m": 900000,
  "1h": 3600000,
  "4h": 14400000,
  "1d": 86400000,
  "1w": 604800000,
};
function rows(tf) {
  const interval = intervals[tf];
  const anchor = tf === "1w" ? Date.UTC(1970, 0, 5) : 0;
  const end = Math.floor((now - anchor) / interval) * interval + anchor;
  return Array.from({ length: 500 }, (_, i) => [
    end - (499 - i) * interval,
    "65000",
    "65100",
    "64900",
    "65000",
    "10",
    end - (498 - i) * interval - 1,
  ]);
}
const markets = Object.fromEntries(
  Object.keys(intervals).map((timeframe) => [
    timeframe,
    {
      timeframe,
      fetched_at: now,
      status: "LIVE",
      candles: rows(timeframe).map((r) => ({
        timestamp: r[0],
        open: +r[1],
        high: +r[2],
        low: +r[3],
        close: +r[4],
        volume: +r[5],
        close_timestamp: r[6],
        closed: r[6] < now,
      })),
    },
  ]),
);
const intent = {
  action: "buy",
  action_timing_days: 0,
  holding_period_days: 7,
  risk_profile: "balanced",
  priority: "avoid_bad_entry",
  owns_btc: false,
  entry_price: null,
};
const result = buildAnalysis(intent, markets, now);
result.risk = calculateRisk(result);
result.assessment = {
  status: "not_configured",
  message:
    "Jev is not configured. Technical calculations are available; no AI recommendation was generated.",
};
result.scenarios = [
  "Upside confirmation is unavailable: no confirmed resistance.",
  "Downside invalidation is unavailable: no confirmed support.",
  "Primary structure: transition. Directional alignment: mixed. Missing data: none.",
];
const technical = {
  score: 50,
  time: now,
  missing: [],
  frames: ["1h", "4h", "1d"].map((timeframe) => ({
    timeframe,
    state: "transition",
    rsi: 50,
    signal: 0,
  })),
};
function makeResponse(submitted = intent, captured = markets, reference = now) {
  const measured = measureMarkets(captured, reference);
  const analysis = buildAnalysis(submitted, captured, reference, measured);
  return {
    ...analysis,
    scenarios: result.scenarios,
    risk: calculateRisk(analysis),
    assessment: result.assessment,
    markets: captured,
    reference_at: reference,
    completed_at: reference,
    technical: buildTechnicalOverview(measured, reference),
  };
}
module.exports = {
  now,
  rows,
  markets,
  intent,
  result,
  technical,
  makeResponse,
};
