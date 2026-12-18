const { test, expect } = require("@playwright/test");
const { prepare } = require("./harness.cjs");
const { makeResponse, technical } = require("./fixtures.cjs");

for (const width of [1440, 900, 390]) {
  test(`complete frozen report and native scrolling at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 1000 });
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    const control = await prepare(page, { realScroll: true });
    control.delayAnalysis = 600;
    await page.goto("/");
    await page.locator(".candle-chart canvas").first().waitFor();
    await expect(
      page.locator("#completed-report,#market-context,#results"),
    ).toHaveCount(0);
    expect(
      control.requests.some((p) =>
        /depth|coins\/markets|fng|Interest|premiumIndex|\/api\/technical/.test(
          p,
        ),
      ),
    ).toBe(false);
    await page.getByRole("button", { name: "ANALYZE BTC" }).click();
    await expect(
      page.locator("#completed-report,#market-context,#results"),
    ).toHaveCount(0);
    await expect
      .poll(() =>
        page.evaluate(() => window.__sockets.every((s) => s.readyState === 3)),
      )
      .toBe(true);
    await page.locator("#completed-report").waitFor();
    await expect
      .poll(() =>
        page
          .locator("#completed-report")
          .evaluate((el) => Math.round(el.getBoundingClientRect().top)),
      )
      .toBe(20);
    await expect(
      page.getByRole("heading", { name: "Inside the BTC market", exact: true }),
    ).toBeInViewport();
    expect(
      await page
        .locator("#results")
        .evaluate((el) => el.getBoundingClientRect().top),
    ).toBeGreaterThan(500);
    for (const name of [
      "KEY STATS",
      "MARKET MOOD",
      "ORDER BOOK",
      "JEV / FINAL ASSESSMENT",
      "POSITION RISK / CALCULATED ON SERVER",
      "SCENARIOS / SERVER ANALYSIS",
      "ANALYSIS.RESULT",
      "TECHNICAL.EVIDENCE",
    ])
      await expect(
        page.getByRole("heading", { name, exact: true }),
      ).toHaveCount(1);
    await expect(
      page.getByRole("heading", {
        name: "Market direction / bear–bull",
        exact: true,
      }),
    ).toHaveCount(1);
    await expect(
      page.getByRole("heading", {
        name: "Your horizon / bear–bull",
        exact: true,
      }),
    ).toHaveCount(1);
    await expect(page.locator(".mood-timeframes>span")).toHaveCount(3);
    expect(await page.locator(".mood-timeframes").innerText()).toMatch(
      /1H[\s\S]*RSI 50[\s\S]*4H[\s\S]*1D/,
    );
    for (const label of [
      "CoinGecko / supply & valuation",
      "Binance / BTCUSDT perpetual",
      "Binance / closed-candle technical direction",
      "Fear & Greed Index by Alternative.me",
      "Binance / 20 levels per side · captured snapshot",
    ])
      await expect(
        page.getByRole("link", { name: label, exact: true }),
      ).toHaveCount(1);
    await expect(page.locator(".chart-caption")).toContainText(
      "FROZEN SNAPSHOT",
    );
    await expect(page.locator("#completed-report")).not.toContainText(
      "refresh 5s",
    );
    expect(control.requests.filter((p) => p === "/api/technical").length).toBe(
      0,
    );
    const report = await page.locator("#completed-report").elementHandle();
    await page.evaluate(() => window.scrollBy(0, 350));
    const top = await page
      .locator("#completed-report")
      .evaluate((el) => el.getBoundingClientRect().top);
    // Dispatch via DOM so Playwright's own auto-scroll cannot mask an application scroll.
    await page
      .locator(".chart-toolbar>button")
      .evaluate((button) => button.click());
    await expect(page.locator(".chart-toolbar>button")).toBeDisabled();
    expect(await report.evaluate((el) => el.isConnected)).toBe(true);
    await expect(page.locator(".chart-toolbar>button")).toBeEnabled();
    expect(await report.evaluate((el) => el.isConnected)).toBe(true);
    expect(
      Math.abs(
        (await page
          .locator("#completed-report")
          .evaluate((el) => el.getBoundingClientRect().top)) - top,
      ),
    ).toBeLessThan(2);
    await page.getByRole("button", { name: "BACK TO LIVE MARKET" }).click();
    await expect(
      page.locator("#completed-report,#market-context,#results"),
    ).toHaveCount(0);
    await expect
      .poll(() =>
        page.evaluate(
          () => window.__sockets.filter((s) => s.readyState === 1).length,
        ),
      )
      .toBe(1);
    expect(errors).toEqual([]);
  });
}

test("form reanalysis uses the new intent, keeps the committed report mounted, and preserves independent direction", async ({
  page,
}) => {
  const control = await prepare(page);
  await page.goto("/");
  await page.locator(".candle-chart canvas").first().waitFor();
  await page.getByRole("button", { name: "ANALYZE BTC" }).click();
  await page.locator("#completed-report").waitFor();
  const old = await page.locator("#completed-report").innerHTML();
  await page.evaluate(() =>
    window.__queryClient.setQueryData(
      ["market", "BTC", "fundamentals"],
      (old) => ({ ...old, marketCap: 1, price: 1 }),
    ),
  );
  expect(await page.locator("#completed-report").innerHTML()).toBe(old);
  const direction = await page
    .locator(".gauges .market-gauge")
    .first()
    .innerHTML();
  await page.locator("select[name=holding]").selectOption("1");
  expect(await page.locator("#completed-report").innerHTML()).toBe(old);
  control.delayAnalysis = 500;
  await page.getByRole("button", { name: "ANALYZE BTC" }).click();
  expect(await page.locator("#completed-report").innerHTML()).toBe(old);
  expect(
    await page.evaluate(() =>
      window.__sockets.every((s) => s.readyState === 3),
    ),
  ).toBe(true);
  await expect(page.locator(".result-heading")).toContainText("1 DAY HORIZON");
  expect(control.intents.at(-1).holding_period_days).toBe(1);
  expect(await page.locator(".gauges .market-gauge").first().innerHTML()).toBe(
    direction,
  );
  expect(control.requests.filter((p) => p === "/api/technical").length).toBe(0);
});

test("invalid required API payload never commits or crashes; a failed replacement preserves every report panel", async ({
  page,
}) => {
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const control = await prepare(page);
  await page.goto("/");
  await page.locator(".candle-chart canvas").first().waitFor();
  const invalid = structuredClone(makeResponse());
  delete invalid.context.momentum["4h"];
  control.response = invalid;
  await page.getByRole("button", { name: "ANALYZE BTC" }).click();
  await expect(page.locator(".notice.error")).toContainText(
    "Invalid analysis response",
  );
  await expect(page.locator("#completed-report")).toHaveCount(0);
  await expect
    .poll(() =>
      page.evaluate(
        () => window.__sockets.filter((s) => s.readyState === 1).length,
      ),
    )
    .toBe(1);
  control.response = null;
  await page.getByRole("button", { name: "ANALYZE BTC" }).click();
  await page.locator("#completed-report").waitFor();
  const old = await page.locator("#completed-report").innerHTML();
  control.response = invalid;
  await page.locator(".chart-toolbar>button").click();
  await expect(page.locator(".notice.error")).toContainText(
    "Invalid analysis response",
  );
  expect(await page.locator("#completed-report").innerHTML()).toBe(old);
  expect(errors).toEqual([]);
});

for (const mode of ["partial", "unavailable", "malformed"]) {
  test(`optional technical data stays honest and renderable when ${mode}`, async ({
    page,
  }) => {
    const control = await prepare(page);
    const response = structuredClone(makeResponse());
    if (mode === "partial") {
      response.technical.frames = response.technical.frames.filter(
        (f) => f.timeframe !== "1d",
      );
      response.technical.missing = ["1d"];
    }
    if (mode === "unavailable") response.technical = null;
    if (mode === "malformed") {
      response.technical.frames[0].rsi = null;
      response.assessment = {
        status: "complete",
        message: "Invalid",
        risk: { choice: 1 },
      };
    }
    control.response = response;
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto("/");
    await page.locator(".candle-chart canvas").first().waitFor();
    await page.getByRole("button", { name: "ANALYZE BTC" }).click();
    await page.locator("#completed-report").waitFor();
    await expect(page.locator(".mood-timeframes>span")).toHaveCount(
      mode === "partial" ? 2 : 0,
    );
    if (mode === "partial")
      await expect(
        page.getByText(
          "Missing: 1d. Missing weights stay neutral; direction is less complete.",
        ),
      ).toHaveCount(1);
    else
      await expect(
        page.locator(".gauges .market-gauge").first().locator(".gauge-value"),
      ).toHaveText("—");
    await expect(
      page.getByRole("link", {
        name: "Binance / closed-candle technical direction",
        exact: true,
      }),
    ).toHaveCount(1);
    expect(errors).toEqual([]);
  });
}
