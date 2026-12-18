const { chromium } = require("@playwright/test");
const fs = require("node:fs");
const path = require("node:path");
const { PNG } = require("pngjs");
const { prepare } = require("./harness.cjs");
const phase = process.argv[2] || "after";
const baseURL = process.env.TEST_BASE_URL || "http://127.0.0.1:3101";
const root = path.resolve(__dirname, "../../../artifacts/frontend-refactor");
async function main() {
  const browser = await chromium.launch({
    headless: true,
    args: ['--disable-gpu', '--force-color-profile=srgb'],
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE,
  });
  const comparisons = [];
  try {
    fs.mkdirSync(path.join(root, phase), { recursive: true });
    for (const [name, width] of [
      ["desktop", 1440],
      ["tablet", 900],
      ["mobile", 390],
    ]) {
      const context = await browser.newContext({
        viewport: { width, height: 1000 },
        deviceScaleFactor: 1,
        locale: "en-US",
        timezoneId: "Asia/Yerevan",
      });
      const page = await context.newPage();
      await prepare(page);
      const errors = [];
      page.on("pageerror", (e) => errors.push(e.message));
      await page.goto(baseURL);
      await page.locator(".candle-chart canvas").first().waitFor();
      await page.getByText("Neutral", { exact: true }).waitFor();
      await page.evaluate(() => document.fonts.ready);
      async function capture(state) {
        await page.waitForTimeout(350);
        await page.evaluate(() => window.scrollTo(0, 0));
        const file = `${name}-${state}.png`;
        await page.screenshot({
          path: path.join(root, phase, file),
          fullPage: true,
          animations: "disabled",
        });
        if (phase !== "before") {
          const before = PNG.sync.read(
            fs.readFileSync(path.join(root, "before", file)),
          );
          const after = PNG.sync.read(
            fs.readFileSync(path.join(root, phase, file)),
          );
          let changed = 0;
          if (before.width !== after.width || before.height !== after.height)
            changed = -1;
          else
            for (let i = 0; i < before.data.length; i += 4)
              if (
                before.data
                  .subarray(i, i + 4)
                  .compare(after.data.subarray(i, i + 4))
              )
                changed++;
          comparisons.push({
            file,
            width: after.width,
            height: after.height,
            changedPixels: changed,
          });
        }
      }
      await capture("live");
      await page.getByRole("button", { name: "ANALYZE BTC" }).click();
      await page.locator("#results").waitFor();
      await capture("analysis");
      await page.goto(`${baseURL}/docs`);
      await page.evaluate(() => document.fonts.ready);
      await capture("docs");
      await page.goto(`${baseURL}/admin/login`);
      await page.evaluate(() => document.fonts.ready);
      await capture("admin-login");
      if (errors.length) throw new Error(errors.join("\n"));
      await context.close();
    }
    fs.writeFileSync(
      path.join(root, `${phase}-comparison.json`),
      JSON.stringify(comparisons, null, 2),
    );
    console.log(
      phase === "before"
        ? "Captured 12 baseline screenshots."
        : JSON.stringify(comparisons, null, 2),
    );
    if (phase !== 'before' && comparisons.some(row => row.changedPixels !== 0)) {
      throw new Error('Visual regression detected. Inspect the before/after artifacts.');
    }
  } finally {
    await browser.close();
  }
}
main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
