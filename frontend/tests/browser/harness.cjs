const {
  now,
  rows,
  markets,
  result,
  technical,
  makeResponse,
} = require("./fixtures.cjs");
async function prepare(page, { realScroll = false } = {}) {
  const requests = [];
  const control = {
    requests,
    failAnalysis: false,
    delayAnalysis: 0,
    analysisCount: 0,
    intents: [],
    response: null,
    failBook: false,
    tradePrice: "65000",
    technical,
  };
  await page.addInitScript(
    ({ now, realScroll }) => {
      const OriginalDate = Date;
      window.Date = class extends OriginalDate {
        constructor(...args) {
          super(...(args.length ? args : [now]));
        }
        static now() {
          return now;
        }
      };
      window.__elapsedTime = 0;
      Object.defineProperty(performance, "now", {
        value: () => window.__elapsedTime,
      });
      window.__renders = { form: 0, chart: 0, results: 0, chartLines: 0 };
      const lastRendered = new Map();
      function rendered(kind, fiber) {
        if (lastRendered.get(kind) === fiber) return false;
        lastRendered.set(kind, fiber);
        window.__renders[kind]++;
        return true;
      }
      window.__REACT_DEVTOOLS_GLOBAL_HOOK__ = {
        supportsFiber: true,
        renderers: new Map(),
        inject(renderer) {
          this.renderers.set(1, renderer);
          return 1;
        },
        checkDCE() {},
        onScheduleFiberRoot() {},
        onCommitFiberUnmount() {},
        onCommitFiberRoot(_id, root) {
          function visit(fiber) {
            if (!fiber) return;
            if (fiber.flags & 1 && typeof fiber.type !== "string") {
              const props = fiber.memoizedProps || {};
              if (
                props.client &&
                typeof props.client.getQueryCache === "function"
              )
                window.__queryClient = props.client;
              if (props.note && props.onSubmit) rendered("form", fiber);
              if (
                props.result &&
                !props.overview &&
                Object.keys(props).length === 1
              )
                rendered("results", fiber);
              if (
                props.candles &&
                props.zones &&
                fiber.updateQueue?.lastEffect &&
                rendered("chart", fiber)
              ) {
                let effect = fiber.updateQueue.lastEffect.next;
                const first = effect;
                let index = 0;
                do {
                  if (index === 2 && effect.tag & 1)
                    window.__renders.chartLines++;
                  effect = effect.next;
                  index++;
                } while (effect !== first);
              }
            }
            visit(fiber.child);
            visit(fiber.sibling);
          }
          visit(root.current);
        },
      };
      window.__sockets = [];
      window.WebSocket = class {
        readyState = 1;
        constructor() {
          window.__sockets.push(this);
          setTimeout(
            () =>
              this.onmessage?.({
                data: JSON.stringify({ s: "BTCUSDT", p: "65000", T: now }),
              }),
            10,
          );
        }
        close() {
          this.readyState = 3;
          this.onclose?.();
        }
      };
      if (!realScroll) Element.prototype.scrollIntoView = function () {};
    },
    { now, realScroll },
  );
  await page.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname;
    let body;
    if (path === "/api/analyze") {
      control.analysisCount++;
      control.intents.push(route.request().postDataJSON());
      requests.push(path);
      if (control.delayAnalysis)
        await new Promise((resolve) =>
          setTimeout(resolve, control.delayAnalysis),
        );
      if (control.failAnalysis)
        return route.fulfill({
          status: 502,
          json: { detail: "Test analysis unavailable." },
        });
      body = control.response ?? {
        ...makeResponse(control.intents.at(-1)),
        technical: control.technical,
      };
    } else if (path === "/api/technical") body = technical;
    else if (path.endsWith("/klines"))
      body = rows(url.searchParams.get("interval"));
    else if (path.endsWith("/depth")) {
      if (control.failBook) return route.fulfill({ status: 403, json: {} });
      body = {
        lastUpdateId: 1,
        bids: Array.from({ length: 20 }, (_, i) => [
          String(64999 - i),
          String(1 + i / 10),
        ]),
        asks: Array.from({ length: 20 }, (_, i) => [
          String(65001 + i),
          String(1 + i / 10),
        ]),
      };
    } else if (path.endsWith("/trades"))
      body = [{ price: control.tradePrice, time: now }];
    else if (path.endsWith("/time")) body = { serverTime: now };
    else if (url.hostname === "api.coingecko.com")
      body = [
        {
          id: "bitcoin",
          current_price: 65000,
          market_cap: 1300000000000,
          max_supply: 21000000,
          total_supply: 20000000,
          circulating_supply: 20000000,
          last_updated: new Date(now).toISOString(),
        },
      ];
    else if (url.hostname === "api.alternative.me")
      body = {
        data: [
          {
            value: "50",
            value_classification: "Neutral",
            timestamp: String(now / 1000),
          },
        ],
      };
    else if (path.endsWith("/openInterest"))
      body = { symbol: "BTCUSDT", openInterest: "100", time: now };
    else if (path.endsWith("/premiumIndex"))
      body = {
        symbol: "BTCUSDT",
        markPrice: "65000",
        lastFundingRate: "0.0001",
        time: now,
        nextFundingTime: now + 3600000,
      };
    else if (path.endsWith("/openInterestHist"))
      body = [
        { symbol: "BTCUSDT", sumOpenInterest: "100", timestamp: now - 300000 },
        { symbol: "BTCUSDT", sumOpenInterest: "110", timestamp: now },
      ];
    if (body !== undefined) {
      if (path !== "/api/analyze") requests.push(path);
      return route.fulfill({ json: body });
    }
    return route.continue();
  });
  return control;
}
module.exports = { prepare };
