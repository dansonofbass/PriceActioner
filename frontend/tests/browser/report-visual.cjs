const { chromium } = require("@playwright/test");
const { PNG } = require("pngjs");
const fs = require("node:fs"),
  path = require("node:path");
const { prepare } = require("./harness.cjs");
const root = path.resolve(__dirname, "../../../artifacts/lifecycle-correction");
function compare(a, b, height = a.height) {
  if (a.width !== b.width || height > a.height || height > b.height) return -1;
  let changed = 0;
  for (let i = 0; i < a.width * height * 4; i += 4)
    if (a.data.subarray(i, i + 4).compare(b.data.subarray(i, i + 4))) changed++;
  return changed;
}
(async () => {
  fs.mkdirSync(path.join(root, "after"), { recursive: true });
  const browser = await chromium.launch({
    headless: true,
    args: ["--disable-gpu", "--force-color-profile=srgb"],
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE,
  });
  const results = [];
  try {
    for (const [name, width] of [
      ["desktop", 1440],
      ["tablet", 900],
      ["mobile", 390],
    ]) {
      const page = await browser.newPage({
        viewport: { width, height: 1000 },
        deviceScaleFactor: 1,
        locale: "en-US",
        timezoneId: "Asia/Yerevan",
      });
      const errors = [];
      page.on("pageerror", (e) => errors.push(e.message));
      await prepare(page);
      await page.goto(process.env.TEST_BASE_URL || "http://127.0.0.1:3101");
      await page.locator(".candle-chart canvas").first().waitFor();
      await page.getByText("$65,000.00", { exact: true }).waitFor();
      await page.evaluate(() => document.fonts.ready);
      await page.waitForTimeout(350);
      const mainBottom = await page
        .locator(".main-grid")
        .evaluate((el) =>
          Math.floor(el.getBoundingClientRect().bottom + scrollY),
        );
      await page.screenshot({
        path: path.join(root, "after", `${width}-live.png`),
        fullPage: true,
        animations: "disabled",
      });
      const a = PNG.sync.read(
          fs.readFileSync(path.join(root, "after", `${width}-live.png`)),
        ),
        b = PNG.sync.read(
          fs.readFileSync(path.join(root, "before", `${width}-live.png`)),
        );
      results.push({
        width,
        view: "unchanged main interface",
        comparedHeight: mainBottom,
        changedPixels: compare(a, b, mainBottom),
      });
      await page.getByRole("button", { name: "ANALYZE BTC" }).click();
      await page.locator("#completed-report").waitFor();
      await page.waitForTimeout(350);
      await page.evaluate(() => scrollTo(0, 0));
      await page.screenshot({
        path: path.join(root, "after", `${width}-analysis.png`),
        fullPage: true,
        animations: "disabled",
      });
      for (const [route, state] of [
        ["/docs", "docs"],
        ["/admin/login", "admin-login"],
      ]) {
        await page.goto(
          (process.env.TEST_BASE_URL || "http://127.0.0.1:3101") + route,
        );
        await page.evaluate(() => document.fonts.ready);
        const file = path.join(root, "after", `${width}-${state}.png`);
        await page.screenshot({
          path: file,
          fullPage: true,
          animations: "disabled",
        });
        const before = PNG.sync.read(
            fs.readFileSync(
              path.resolve(
                __dirname,
                `../../../artifacts/frontend-refactor/before/${name}-${state}.png`,
              ),
            ),
          ),
          after = PNG.sync.read(fs.readFileSync(file));
        results.push({
          width,
          view: state,
          changedPixels:
            before.height === after.height ? compare(after, before) : -1,
        });
      }
      if (errors.length) throw new Error(errors.join("\n"));
      await page.close();
    }
    fs.writeFileSync(
      path.join(root, "visual-comparison.json"),
      JSON.stringify(results, null, 2),
    );
    console.log(results);
    if (results.some((r) => r.changedPixels !== 0))
      throw new Error("Unexpected changes in unaffected UI regions.");
  } finally {
    await browser.close();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
