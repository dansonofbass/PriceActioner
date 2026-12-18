const { test, expect } = require("@playwright/test");
const fs = require("node:fs");
const path = require("node:path");
const { prepare } = require("./harness.cjs");
const {
  now,
  result,
  markets,
  technical,
  makeResponse,
} = require("./fixtures.cjs");

async function ready(page) {
  const control = await prepare(page);
  await page.goto("/");
  await page.locator(".candle-chart canvas").first().waitFor();
  await expect(page.locator(".market-price")).toHaveText("$65,000.00");
  await expect(page.locator("#market-context")).toHaveCount(0);
  return control;
}
const refresh = (page) => page.locator(".chart-toolbar > button");

test("hidden tabs suspend REST polling and the live socket without accumulating subscriptions", async ({
  page,
}) => {
  const control = await ready(page);
  await page.evaluate(() => {
    Object.defineProperty(document, "visibilityState", {
      configurable: true,
      value: "hidden",
    });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await expect
    .poll(() =>
      page.evaluate(() => window.__sockets.every((s) => s.readyState === 3)),
    )
    .toBe(true);
  const count = control.requests.length;
  await page.waitForTimeout(5200);
  expect(control.requests.length).toBe(count);
  await page.evaluate(() => {
    Object.defineProperty(document, "visibilityState", {
      configurable: true,
      value: "visible",
    });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await expect
    .poll(() =>
      page.evaluate(
        () => window.__sockets.filter((s) => s.readyState === 1).length,
      ),
    )
    .toBe(1);
  expect(await page.evaluate(() => window.__sockets.length)).toBe(2);
});

test("analysis suspends transport and polling; captured timeframes stay frozen; return restores one stream", async ({
  page,
}) => {
  const control = await ready(page);
  expect(
    await page.evaluate(
      () => window.__sockets.filter((s) => s.readyState === 1).length,
    ),
  ).toBe(1);
  await page.getByRole("button", { name: "ANALYZE BTC" }).click();
  await page.locator("#results").waitFor();
  expect(
    await page.evaluate(() =>
      window.__sockets.every((s) => s.readyState === 3),
    ),
  ).toBe(true);
  const captured = await page.locator("#results").innerHTML(),
    requests = control.requests.length;
  await page.evaluate(
    ({ now }) =>
      window.__sockets[0].onmessage({
        data: JSON.stringify({ s: "BTCUSDT", p: "1", T: now + 1000 }),
      }),
    { now },
  );
  await page.getByRole("button", { name: "1H", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "1H", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await page.waitForTimeout(5200);
  expect(control.requests.length).toBe(requests);
  expect(await page.locator("#results").innerHTML()).toBe(captured);
  await expect(page.locator(".market-price")).toHaveText("$65,000.00");
  await page.evaluate(() => {
    window.__elapsedTime = 10000;
  });
  await expect(page.locator("footer time")).toContainText("16:00:10");
  await page.getByRole("button", { name: "BACK TO LIVE MARKET" }).click();
  await expect(page.locator("#results")).toHaveCount(0);
  await expect
    .poll(() =>
      page.evaluate(
        () => window.__sockets.filter((s) => s.readyState === 1).length,
      ),
    )
    .toBe(1);
  await expect.poll(() => control.requests.length).toBeGreaterThan(requests);
  expect(await page.evaluate(() => window.__sockets.length)).toBe(2);
});

test("Refresh atomically replaces the last successful intent; failure retains the report; duplicate operations are blocked", async ({
  page,
}) => {
  const control = await ready(page);
  await page.getByRole("button", { name: "ANALYZE BTC" }).click();
  await page.locator("#results").waitFor();
  const captured = await page.locator("#results").innerHTML();
  await page.getByRole("radio", { name: "SELL BTC", exact: true }).check();
  control.failAnalysis = true;
  await refresh(page).click();
  await expect(page.locator(".notice.error[role=alert]")).toContainText(
    "Test analysis unavailable.",
  );
  expect(await page.locator("#results").innerHTML()).toBe(captured);
  expect(control.intents.at(-1).action).toBe("buy");
  expect(
    await page.evaluate(() =>
      window.__sockets.every((s) => s.readyState === 3),
    ),
  ).toBe(true);
  control.failAnalysis = false;
  control.delayAnalysis = 800;
  const freshMarkets = structuredClone(markets);
  for (const market of Object.values(freshMarkets)) {
    market.fetched_at = now + 6000;
    for (const candle of market.candles) {
      candle.open = 66000;
      candle.close = 66000;
      candle.high = 66100;
      candle.low = 65900;
    }
  }
  control.response = makeResponse(
    result.context.user_intent,
    freshMarkets,
    now + 6000,
  );
  control.tradePrice = "66000";
  // Move beyond the fast-feed freshness window; slow feeds should still be reused.
  await page.evaluate(
    ({ now }) => {
      Date.now = () => now + 6000;
    },
    { now },
  );
  const count = control.analysisCount;
  await refresh(page).click();
  await expect(refresh(page)).toBeDisabled();
  expect(await page.locator("#results").innerHTML()).toBe(captured);
  await page.locator("form").evaluate((form) => {
    form.requestSubmit();
    form.requestSubmit();
  });
  await expect(page.locator(".result-price strong")).toHaveText("$66,000.00");
  await expect(page.locator(".market-price")).toHaveText("$66,000.00");
  expect(control.analysisCount).toBe(count + 1);
  expect(control.intents.at(-1).action).toBe("buy");
  expect(
    control.requests.filter((p) => p.includes("/coins/markets")).length,
  ).toBe(1);
  expect(control.requests.filter((p) => p.includes("/fng/")).length).toBe(1);
});

test("initial failure recovers live mode; returning during Refresh rejects its late response", async ({
  page,
}) => {
  const control = await ready(page);
  control.failAnalysis = true;
  await page.getByRole("button", { name: "ANALYZE BTC" }).click();
  await expect(page.locator(".notice.error[role=alert]")).toContainText(
    "Test analysis unavailable.",
  );
  await expect(page.locator("#results")).toHaveCount(0);
  await expect
    .poll(() =>
      page.evaluate(
        () => window.__sockets.filter((s) => s.readyState === 1).length,
      ),
    )
    .toBe(1);
  control.failAnalysis = false;
  await page.getByRole("button", { name: "ANALYZE BTC" }).click();
  await page.locator("#results").waitFor();
  control.delayAnalysis = 700;
  await refresh(page).click();
  await page.getByRole("button", { name: "BACK TO LIVE MARKET" }).click();
  await page.waitForTimeout(1000);
  await expect(page.locator("#results")).toHaveCount(0);
  expect(
    await page.evaluate(
      () => window.__sockets.filter((s) => s.readyState === 1).length,
    ),
  ).toBe(1);
});

test("optional provider failure keeps analysis usable through the existing unavailable UI", async ({
  page,
}) => {
  const control = await prepare(page);
  control.failBook = true;
  await page.goto("/");
  await page.locator(".candle-chart canvas").first().waitFor();
  await page.getByRole("button", { name: "ANALYZE BTC" }).click();
  await page.locator("#results").waitFor();
  await expect(
    page.getByText("Order book unavailable in this snapshot."),
  ).toBeVisible();
  await expect(
    page.getByText(
      "Liquidity data is missing or delayed; execution quality cannot be assessed.",
    ),
  ).toBeVisible();
  await expect(page.locator(".result-price strong")).toHaveText("$65,000.00");
});

test("snapshot charts show missing frames without live fetches and reuse meaningful price-line inputs", async ({
  page,
}) => {
  const control = await ready(page);
  const response = structuredClone({
    ...result,
    markets,
    reference_at: now,
    completed_at: now,
  });
  delete response.markets["1w"];
  response.context.support_resistance["5m"].nearest_support = {
    low: 63900,
    high: 64100,
    midpoint: 64000,
    strength: 50,
    touches: 2,
    major: false,
    zone_type: "support",
    breakdown: { touches: 2 },
  };
  control.response = response;
  await page.getByRole("button", { name: "ANALYZE BTC" }).click();
  await page.locator("#results").waitFor();
  const effects = await page.evaluate(() => window.__renders.chartLines);
  const canvas = await page
    .locator(".candle-chart canvas")
    .first()
    .elementHandle();
  await refresh(page).click();
  await expect(refresh(page)).toBeEnabled();
  expect(await page.evaluate(() => window.__renders.chartLines)).toBe(effects);
  expect(await canvas.evaluate((el) => el.isConnected)).toBe(true);
  const requests = control.requests.length;
  await page.getByRole("button", { name: "1W", exact: true }).click();
  await expect(
    page.getByText("MARKET DATA UNAVAILABLE", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText("This timeframe was unavailable at analysis time."),
  ).toBeVisible();
  expect(control.requests.length).toBe(requests);
});

test("trade bursts leave the form and chart unrendered; chart and line effects survive data-only updates", async ({
  page,
}) => {
  await ready(page);
  const initial = await page.evaluate(() => ({ ...window.__renders }));
  expect(initial.form).toBeGreaterThan(0);
  expect(initial.chart).toBeGreaterThan(0);
  await page.evaluate(() => {
    window.__chartCanvas = document.querySelector(".candle-chart canvas");
  });
  for (let i = 1; i <= 20; i++) {
    await page.evaluate(
      ({ now, i }) =>
        window.__sockets[0].onmessage({
          data: JSON.stringify({
            s: "BTCUSDT",
            p: String(65000 + i),
            T: now + i,
          }),
        }),
      { now, i },
    );
    await page.waitForTimeout(10);
  }
  await expect(page.locator(".market-price")).toHaveText("$65,020.00");
  const after = await page.evaluate(() => ({ ...window.__renders }));
  expect(after.form - initial.form).toBe(0);
  expect(after.chart - initial.chart).toBe(0);
  expect(after.chartLines - initial.chartLines).toBe(0);
  await refresh(page).click();
  await expect(refresh(page)).toBeEnabled();
  expect(
    (await page.evaluate(() => window.__renders.chart)) - after.chart,
  ).toBe(0);
  expect(
    await page.evaluate(
      () =>
        document.querySelector(".candle-chart canvas") === window.__chartCanvas,
    ),
  ).toBe(true);
  expect(
    (await page.evaluate(() => window.__renders.chartLines)) -
      initial.chartLines,
  ).toBe(0);
  await page.getByRole("button", { name: "ANALYZE BTC" }).click();
  await page.locator("#results").waitFor();
  const snapshot = await page.evaluate(() => ({ ...window.__renders }));
  expect(snapshot.results).toBeGreaterThan(0);
  expect(snapshot.chartLines - initial.chartLines).toBe(0);
  await page.evaluate(
    ({ now }) =>
      window.__sockets[0].onmessage({
        data: JSON.stringify({ s: "BTCUSDT", p: "1", T: now + 100 }),
      }),
    { now },
  );
  await page.waitForTimeout(50);
  expect(
    (await page.evaluate(() => window.__renders.results)) - snapshot.results,
  ).toBe(0);
  const evidence = {
    tradeMessages: 20,
    formRenders: after.form - initial.form,
    chartRenders: after.chart - initial.chart,
    chartLineEffects: after.chartLines - initial.chartLines,
    chartCanvasPreserved: true,
    completedReportRendersFromLateTrade: 0,
  };
  fs.mkdirSync(
    path.resolve(__dirname, "../../../artifacts/frontend-refactor"),
    { recursive: true },
  );
  fs.writeFileSync(
    path.resolve(
      __dirname,
      "../../../artifacts/frontend-refactor/render-evidence.json",
    ),
    JSON.stringify(evidence, null, 2),
  );
});
