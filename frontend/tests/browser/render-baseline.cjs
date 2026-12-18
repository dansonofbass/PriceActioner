const { chromium } = require("@playwright/test");
const fs = require("node:fs");
const path = require("node:path");
const { prepare } = require("./harness.cjs");
const { now } = require("./fixtures.cjs");
(async () => {
  const browser = await chromium.launch({
    headless: true,
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE,
  });
  try {
    const page = await browser.newPage();
    await prepare(page);
    await page.goto(process.env.TEST_BASE_URL || "http://127.0.0.1:3102");
    await page.locator(".candle-chart canvas").first().waitFor();
    await page.getByText("Neutral", { exact: true }).waitFor();
    const before = await page.evaluate(() => ({ ...window.__renders }));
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
    const after = await page.evaluate(() => ({ ...window.__renders }));
    const evidence = {
      tradeMessages: 20,
      formRenders: after.form - before.form,
      chartRenders: after.chart - before.chart,
      chartLineEffects: after.chartLines - before.chartLines,
    };
    fs.writeFileSync(
      path.resolve(
        __dirname,
        "../../../artifacts/frontend-refactor/render-baseline.json",
      ),
      JSON.stringify(evidence, null, 2),
    );
    console.log(evidence);
  } finally {
    await browser.close();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
