const { test } = require("node:test");
const assert = require("node:assert/strict");
const {
  now,
  markets,
  result,
  intent,
  technical,
} = require("./browser/fixtures.cjs");
const { validateAnalysisResponse } = require("../lib/analysis-response.ts");
const {
  buildTechnicalOverview,
  measureMarkets,
  buildAnalysis,
  analyzeMarket,
} = require("../lib/server/analysis.ts");
const response = () =>
  structuredClone({
    ...result,
    markets,
    reference_at: now,
    completed_at: now,
    technical,
  });

test("an overall deadline cancels paused offline queries instead of leaving analysis pending", async (t) => {
  const { onlineManager } = require("@tanstack/react-query");
  const { createMarketQueryClient } = require("../lib/market-queries.ts");
  const { collectSnapshot } = require("../lib/analysis-snapshot.ts");
  const deadline = new AbortController(),
    nativeTimeout = AbortSignal.timeout.bind(AbortSignal);
  t.mock.method(Date, "now", () => now);
  t.mock.method(AbortSignal, "timeout", (ms) =>
    ms === 60000 ? deadline.signal : nativeTimeout(ms),
  );
  t.mock.method(global, "fetch", async () => Response.json(response()));
  const client = createMarketQueryClient();
  onlineManager.setOnline(false);
  try {
    const pending = collectSnapshot(
      client,
      intent,
      { quote: null, stale: true },
      new AbortController().signal,
    );
    await new Promise((resolve) => setImmediate(resolve));
    deadline.abort(
      new DOMException("Snapshot collection timed out.", "TimeoutError"),
    );
    await assert.rejects(pending, /timed out/);
  } finally {
    client.clear();
    onlineManager.setOnline(true);
  }
});

test("independent direction retains 20/50/30 weights, reused measurements, partial frames and honest total failure", () => {
  const measured = measureMarkets(markets, now);
  measured["1h"].signal = 1;
  measured["4h"].signal = -1;
  measured["1d"].signal = 0.5;
  const overview = buildTechnicalOverview(measured, now);
  assert.equal(overview.score, 50 + (0.2 - 0.5 + 0.15) * 50);
  assert.deepEqual(
    overview.frames.map((f) => f.timeframe),
    ["1h", "4h", "1d"],
  );
  assert.equal(overview.frames[0].rsi, measured["1h"].momentum.rsi14);
  const buy = buildAnalysis(intent, markets, now, measured),
    sell = buildAnalysis(
      { ...intent, action: "sell", holding_period_days: null },
      markets,
      now,
      measured,
    );
  assert.notEqual(
    buy.context.analysis_plan.primary_timeframe,
    sell.context.analysis_plan.primary_timeframe,
  );
  assert.deepEqual(buildTechnicalOverview(measured, now), overview);
  delete measured["4h"];
  assert.deepEqual(buildTechnicalOverview(measured, now).missing, ["4h"]);
  assert.equal(
    buildTechnicalOverview(measured, now).score,
    50 + (0.2 + 0.15) * 50,
  );
  assert.equal(buildTechnicalOverview({}, now), null);
});

test("nested report boundaries reject required corruption before committing a snapshot", (t) => {
  t.mock.method(Date, "now", () => now);
  validateAnalysisResponse(response(), intent);
  const corruptions = [
    (x) => delete x.context.momentum["4h"],
    (x) => (x.context.momentum["4h"].rsi14 = "bad"),
    (x) => (x.context.market_structures["4h"].state = 1),
    (x) => (x.context.support_resistance["4h"].nearest_support = {}),
    (x) => (x.context.volume["4h"].classification = null),
    (x) => (x.context.volatility["4h"].atr14 = Infinity),
    (x) => (x.context.price_action["4h"].events = [null]),
    (x) => (x.context.thesis_invalidation.weakening_conditions = [null]),
    (x) => (x.context.deterministic_evidence.breakdown["4h"].signal = null),
    (x) => (x.alignment.alignment_score = NaN),
    (x) => (x.risk.reference_price = null),
    (x) => (x.scenarios = [{}]),
    (x) => (x.context.user_intent.action = "sell"),
    (x) => (x.completed_at = now - 1),
    (x) => (x.context.generated_at = "bad"),
  ];
  for (const corrupt of corruptions) {
    const value = response();
    corrupt(value);
    assert.throws(
      () => validateAnalysisResponse(value, intent),
      /Invalid analysis response/,
    );
  }
});

test("malformed optional technical and Jev fields become visible unavailable states without inventing values", (t) => {
  t.mock.method(Date, "now", () => now);
  const value = response();
  value.technical.frames[0].rsi = "bad";
  value.assessment = {
    status: "complete",
    message: "Bad result",
    recommendation: { choice: 1 },
  };
  validateAnalysisResponse(value, intent);
  assert.equal(value.technical, null);
  assert.match(value.technical_error, /unavailable/);
  assert.equal(value.assessment.status, "unavailable");
  assert.equal(value.assessment.recommendation, undefined);
  const partial = response();
  partial.technical.frames = partial.technical.frames.filter(
    (f) => f.timeframe !== "4h",
  );
  partial.technical.missing = ["4h"];
  validateAnalysisResponse(partial, intent);
  assert.equal(partial.technical.frames.length, 2);
  const absent = response();
  absent.technical = null;
  absent.technical_error = { bad: true };
  validateAnalysisResponse(absent, intent);
  assert.equal(absent.technical_error, undefined);
});

test("analysis returns independent direction with exactly six upstream candle requests and no technical refetch", async (t) => {
  t.mock.method(Date, "now", () => now);
  const { rows } = require("./browser/fixtures.cjs");
  const urls = [];
  t.mock.method(global, "fetch", async (url) => {
    urls.push(url);
    return Response.json(rows(new URL(url).searchParams.get("interval")));
  });
  const value = await analyzeMarket(intent, new AbortController().signal);
  assert.equal(urls.length, 6);
  assert.equal(new Set(urls).size, 6);
  assert.equal(value.technical.time, value.reference_at);
  assert.equal(value.technical.frames.length, 3);
});

test("required provider rate limits retain the failing resource and HTTP reason", async (t) => {
  t.mock.method(Date, "now", () => now);
  const { rows } = require("./browser/fixtures.cjs");
  t.mock.method(global, "fetch", async (url) => {
    const tf = new URL(url).searchParams.get("interval");
    return tf === "5m"
      ? Response.json({}, { status: 429 })
      : Response.json(rows(tf));
  });
  await assert.rejects(
    analyzeMarket(intent, new AbortController().signal),
    /5m:.*HTTP 429/,
  );
});
