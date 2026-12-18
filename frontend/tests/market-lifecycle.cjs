const { test } = require("node:test");
const assert = require("node:assert/strict");
const {
  now,
  rows,
  markets,
  result,
  technical,
} = require("./browser/fixtures.cjs");
const { QueryObserver } = require("@tanstack/react-query");
const {
  createMarketQueryClient,
  candleOptions,
  overviewOptions,
} = require("../lib/market-queries.ts");
const { normalizeCandles } = require("../lib/public-market.ts");
const {
  numeric,
  parseBook,
  parseFear,
  parseTechnical,
  ProviderError,
} = require("../lib/market-overview.ts");
const { collectSnapshot } = require("../lib/analysis-snapshot.ts");
const { createQuoteStore, parseQuote } = require("../lib/quote-store.ts");
const intent = result.context.user_intent;
const quote = { quote: { price: 65000, time: now }, stale: false };

test("Next.js analyze route returns its own calculation markets and distinct timestamp fields", async (t) => {
  const Module = require("node:module"),
    path = require("node:path");
  const resolve = Module._resolveFilename;
  Module._resolveFilename = function (id, ...args) {
    return resolve.call(
      this,
      id.startsWith("@/") ? path.join(__dirname, "..", id.slice(2)) : id,
      ...args,
    );
  };
  let POST;
  try {
    ({ POST } = require("../app/api/analyze/route.ts"));
  } finally {
    Module._resolveFilename = resolve;
  }
  t.mock.method(Date, "now", () => now);
  t.mock.method(global, "fetch", providerFetch);
  const response = await POST(
    new Request("http://localhost/api/analyze", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(intent),
    }),
  );
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.equal(data.reference_at, now);
  assert.equal(data.completed_at, now);
  assert.equal(Date.parse(data.timestamp), now);
  assert.deepEqual(Object.keys(data.markets), [
    "5m",
    "15m",
    "1h",
    "4h",
    "1d",
    "1w",
  ]);
  assert.equal(data.context.current_price, 65000);
  assert.ok(data.scenarios.length);
  assert.ok(data.risk);
  assert.match(response.headers.get("Cache-Control"), /no-store/);
  const local = await POST(
    new Request("http://localhost/api/analyze", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Host: "127.0.0.1:3101",
        Origin: "http://127.0.0.1:3101",
      },
      body: JSON.stringify(intent),
    }),
  );
  assert.equal(local.status, 200);
  const foreign = await POST(
    new Request("http://localhost/api/analyze", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Host: "127.0.0.1:3101",
        Origin: "https://attacker.example",
      },
      body: JSON.stringify(intent),
    }),
  );
  assert.equal(foreign.status, 403);
  const cancelled = new AbortController();
  cancelled.abort();
  const stopped = await POST(
    new Request("http://localhost/api/analyze", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(intent),
      signal: cancelled.signal,
    }),
  );
  assert.equal(stopped.status, 499);
});

test("server acquisition establishes its cutoff before requests cross a candle boundary", async (t) => {
  const { analyzeMarket } = require("../lib/server/analysis.ts");
  let wall = now;
  t.mock.method(Date, "now", () => wall);
  t.mock.method(global, "fetch", async (url) => {
    const timeframe = new URL(url).searchParams.get("interval");
    const data = rows(timeframe);
    if (timeframe === "5m") {
      data.at(-1)[2] = "100100";
      data.at(-1)[4] = "100000";
    }
    wall = now + 300001;
    return Response.json(data);
  });
  const response = await analyzeMarket(intent, new AbortController().signal);
  assert.equal(response.reference_at, now);
  assert.equal(Date.parse(response.timestamp), now);
  assert.equal(response.context.current_price, 65000);
  assert.equal(response.markets["5m"].candles.at(-1).close, 100000);
  assert.equal(response.markets["5m"].candles.at(-1).closed, true);
  assert.equal(response.markets["5m"].fetched_at, now + 300001);
});

function providerFetch(url) {
  const path = String(url);
  let body;
  if (path === "/api/analyze")
    body = {
      ...result,
      markets,
      reference_at: now,
      completed_at: now + 1,
      technical,
    };
  else if (path.includes("/trades")) body = [{ price: "65000", time: now }];
  else if (path.includes("/depth"))
    body = { lastUpdateId: 1, bids: [["64999", "1"]], asks: [["65001", "1"]] };
  else if (path.includes("coingecko"))
    body = [
      {
        id: "bitcoin",
        current_price: 65000,
        last_updated: new Date(now).toISOString(),
      },
    ];
  else if (path.includes("alternative.me"))
    body = {
      data: [
        { value: "50", value_classification: "Neutral", timestamp: now / 1000 },
      ],
    };
  else if (path.includes("openInterestHist"))
    body = [
      { symbol: "BTCUSDT", sumOpenInterest: "100", timestamp: now - 300000 },
      { symbol: "BTCUSDT", sumOpenInterest: "110", timestamp: now },
    ];
  else if (path.includes("premiumIndex"))
    body = {
      symbol: "BTCUSDT",
      markPrice: "65000",
      lastFundingRate: "0.0001",
      time: now,
      nextFundingTime: now + 3600000,
    };
  else if (path.includes("openInterest"))
    body = { symbol: "BTCUSDT", openInterest: "100", time: now };
  else if (path.includes("/klines"))
    body = rows(new URL(path).searchParams.get("interval"));
  else throw new Error(`Unexpected URL: ${url}`);
  return Promise.resolve(Response.json(body));
}

test("shared cache deduplicates consumers and concurrent requests; background failure retains data", async (t) => {
  t.mock.method(Date, "now", () => now);
  let calls = 0;
  t.mock.method(global, "fetch", (...args) => {
    calls++;
    return providerFetch(...args);
  });
  const client = createMarketQueryClient();
  try {
    const options = candleOptions("5m");
    const [a, b] = await Promise.all([
      client.fetchQuery(options),
      client.fetchQuery(options),
    ]);
    assert.equal(calls, 1);
    assert.equal(a, b);
    const observer = new QueryObserver(client, options);
    const unsubscribe = observer.subscribe(() => {});
    assert.equal(await client.fetchQuery(options), a);
    assert.equal(calls, 1);
    unsubscribe();
    t.mock.method(global, "fetch", async () =>
      Response.json({}, { status: 429 }),
    );
    await assert.rejects(
      client.fetchQuery({ ...options, staleTime: 0 }),
      /HTTP 429/,
    );
    assert.deepEqual(client.getQueryData(options.queryKey), a);
    assert.equal(
      client
        .getDefaultOptions()
        .queries.retry(0, new ProviderError("Rate limit", 429)),
      false,
    );
    assert.equal(
      client
        .getDefaultOptions()
        .queries.retry(0, new ProviderError("Temporary", 503)),
      true,
    );
    assert.equal(
      client
        .getDefaultOptions()
        .queries.retry(1, new ProviderError("Temporary", 503)),
      false,
    );
  } finally {
    client.clear();
  }
});

test("timeframe observers never display the previous response; cancellation aborts requests", async (t) => {
  t.mock.method(Date, "now", () => now);
  const client = createMarketQueryClient();
  let aborted = false;
  t.mock.method(
    global,
    "fetch",
    (url, { signal }) =>
      new Promise((resolve, reject) => {
        if (String(url).includes("interval=15m"))
          return resolve(Response.json(rows("15m")));
        signal.addEventListener(
          "abort",
          () => {
            aborted = true;
            reject(new DOMException("Aborted", "AbortError"));
          },
          { once: true },
        );
      }),
  );
  try {
    const observer = new QueryObserver(client, candleOptions("5m"));
    const unsubscribe = observer.subscribe(() => {});
    observer.setOptions(candleOptions("15m"));
    assert.equal(observer.getCurrentResult().data, undefined);
    await client.fetchQuery(candleOptions("15m"));
    assert.equal(aborted, true);
    assert.equal(observer.getCurrentResult().data.timeframe, "15m");
    assert.equal(client.getQueryData(candleOptions("5m").queryKey), undefined);
    unsubscribe();
    const pending = client.fetchQuery(candleOptions("1h"));
    await client.cancelQueries({ queryKey: ["market"] });
    await assert.rejects(pending);
    assert.equal(client.getQueryData(candleOptions("1h").queryKey), undefined);
  } finally {
    client.clear();
  }
});

test("atomic immutable snapshots reuse fresh slow providers, retain their timestamps, and tolerate optional failure", async (t) => {
  t.mock.method(Date, "now", () => now);
  const calls = [];
  t.mock.method(global, "fetch", (...args) => {
    calls.push(args[0]);
    return providerFetch(...args);
  });
  const client = createMarketQueryClient();
  try {
    const cached = await client.fetchQuery(overviewOptions.fundamentals);
    const snapshot = await collectSnapshot(
      client,
      intent,
      quote,
      new AbortController().signal,
    );
    assert.equal(
      calls.filter((url) => String(url).includes("coingecko")).length,
      1,
    );
    assert.equal(snapshot.referenceAt, now);
    assert.equal(snapshot.completedAt, now + 1);
    assert.equal(Date.parse(snapshot.result.timestamp), snapshot.referenceAt);
    assert.equal(snapshot.overview.fundamentals.data.time, cached.time);
    assert.equal(snapshot.markets["5m"].fetched_at, now);
    assert.ok(Object.isFrozen(snapshot));
    assert.ok(Object.isFrozen(snapshot.markets["5m"].candles));
    assert.ok(!Object.isFrozen(cached));
    const original = snapshot.overview.fundamentals.data.price;
    cached.price = 1;
    assert.equal(snapshot.overview.fundamentals.data.price, original);
    const cutoff = snapshot.referenceAt;
    assert.ok(
      snapshot.markets["5m"].candles.some((c) => c.close_timestamp >= cutoff),
    );
    assert.equal(snapshot.result.context.current_price, 65000);
    client.clear();
    t.mock.method(global, "fetch", (url, ...rest) =>
      String(url).includes("/depth")
        ? Promise.resolve(Response.json({}, { status: 403 }))
        : providerFetch(url, ...rest),
    );
    const partial = await collectSnapshot(
      client,
      intent,
      quote,
      new AbortController().signal,
    );
    assert.equal(partial.overview.book.data, null);
    assert.match(partial.overview.book.error, /403/);
    assert.equal(partial.result.context.current_price, 65000);
    assert.ok(partial.overview.fear.data);
  } finally {
    client.clear();
  }
});

test("snapshot cancellation aborts provider work and cannot return a late successful report", async (t) => {
  const client = createMarketQueryClient(),
    controller = new AbortController();
  let aborted = 0;
  t.mock.method(
    global,
    "fetch",
    (_url, { signal }) =>
      new Promise((_resolve, reject) => {
        signal.addEventListener(
          "abort",
          () => {
            aborted++;
            reject(new DOMException("Aborted", "AbortError"));
          },
          { once: true },
        );
      }),
  );
  try {
    const pending = collectSnapshot(client, intent, quote, controller.signal);
    await new Promise((resolve) => setImmediate(resolve));
    controller.abort();
    await assert.rejects(pending);
    assert.ok(aborted >= 5);
  } finally {
    client.clear();
  }
});

test("strict boundaries reject coercion, invalid OHLC, duplicates, gaps, intervals and malformed technical data", () => {
  for (const invalid of [null, true, false, "", " ", [], [1], {}])
    assert.equal(numeric(invalid), null);
  for (const column of [0, 1, 2, 3, 4, 5, 6]) {
    const invalid = rows("5m")
      .slice(-2)
      .map((row) => [...row]);
    invalid[0][column] = null;
    assert.throws(() => normalizeCandles(invalid, now, "5m"));
  }
  for (const invalid of [
    [rows("5m")[0], rows("5m")[0]],
    [rows("5m")[0], rows("5m")[2]],
    [[1, "100", "101", "99", "100", "1", 300000]],
    [[0, "0", "101", "99", "100", "1", 299999]],
    [[0, "100", "90", "99", "100", "1", 299999]],
  ])
    assert.throws(() => normalizeCandles(invalid, now, "5m"));
  assert.throws(() =>
    parseBook({
      lastUpdateId: 1,
      bids: [
        ["100", "1"],
        ["100", "2"],
      ],
      asks: [["101", "1"]],
    }),
  );
  assert.throws(() =>
    parseBook({
      lastUpdateId: 1.1,
      bids: [["100", "1"]],
      asks: [["101", "1"]],
    }),
  );
  assert.throws(() =>
    parseFear({
      data: [
        { value: "50", value_classification: "Neutral", timestamp: "1.2345" },
      ],
    }),
  );
  assert.throws(() =>
    parseTechnical({
      score: 50,
      time: now,
      frames: [{ timeframe: "1h", state: "fake", rsi: 50, signal: 0 }],
      missing: [],
    }),
  );
  assert.throws(() => parseQuote(null, now));
  assert.throws(() => parseQuote(100, now + 0.5));
});

test("one WebSocket, healthy-stream fallback suppression, stale recovery, ordering, suspension and restoration", async (t) => {
  let time = now;
  t.mock.method(Date, "now", () => time);
  t.mock.timers.enable({ apis: ["setInterval", "setTimeout"] });
  const document = new EventTarget();
  document.visibilityState = "visible";
  const previousDocument = global.document;
  global.document = document;
  t.after(() => {
    if (previousDocument === undefined) delete global.document;
    else global.document = previousDocument;
  });
  const sockets = [];
  class Socket {
    readyState = 1;
    constructor() {
      sockets.push(this);
    }
    close() {
      this.readyState = 3;
      this.onclose?.();
    }
    trade(price, eventTime = time) {
      this.onmessage?.({
        data: JSON.stringify({ s: "BTCUSDT", p: String(price), T: eventTime }),
      });
    }
  }
  t.mock.property(global, "WebSocket", Socket);
  let polls = 0;
  t.mock.method(global, "fetch", async () => {
    polls++;
    return Response.json([{ price: "65000", time }]);
  });
  const store = createQuoteStore();
  const flush = () => new Promise((resolve) => setImmediate(resolve));
  try {
    store.start();
    store.start();
    await flush();
    assert.equal(sockets.length, 1);
    assert.equal(polls, 1);
    sockets[0].trade(65001);
    const previous = store.getSnapshot();
    sockets[0].trade(1, time - 1000);
    assert.equal(store.getSnapshot(), previous);
    t.mock.timers.tick(5000);
    await flush();
    assert.equal(polls, 1);
    time += 20000;
    t.mock.timers.tick(5000);
    await flush();
    assert.equal(polls, 2);
    sockets[0].close();
    await flush();
    t.mock.timers.tick(3000);
    assert.equal(sockets.length, 2);
    store.stop();
    t.mock.timers.tick(30000);
    assert.equal(sockets.length, 2);
    assert.equal(sockets[1].readyState, 3);
    const stopped = store.getSnapshot();
    sockets[1].trade(1);
    assert.equal(store.getSnapshot(), stopped);
    store.start();
    await flush();
    assert.equal(sockets.length, 3);
    document.visibilityState = "hidden";
    document.dispatchEvent(new Event("visibilitychange"));
    const hiddenPolls = polls;
    t.mock.timers.tick(30000);
    assert.equal(polls, hiddenPolls);
    assert.equal(sockets[2].readyState, 3);
    document.visibilityState = "visible";
    document.dispatchEvent(new Event("visibilitychange"));
    assert.equal(sockets.length, 4);
  } finally {
    store.stop();
  }
});
