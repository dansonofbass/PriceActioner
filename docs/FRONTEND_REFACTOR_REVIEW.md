# Public frontend refactor — local review

Implementation date: 2026-12-19. Everything remains local and uncommitted.

## Outcome and architecture

The public homepage now uses a page-scoped TanStack Query 5.108.9 client for external REST market feeds. The installed package supports React 18/19; the application remains on its existing React 19 / Next.js 15 versions. Neither the root layout nor admin providers were changed.

The verified execution path is browser → same-origin `/api/analyze` → Next.js Node runtime → `lib/server/analysis.ts`. Calculations still execute inside Next.js. There is no FastAPI call or new external backend dependency. The existing optional Jev assessment remains in place. Python, Redis, authentication, admin implementation, and the legacy workspace were not edited.

The existing calculation functions, indicator formulas, weighting, scenarios, risk calculations and assessment behavior were preserved. The engine change establishes the cutoff before acquisition, supplies that cutoff to the existing deterministic calculation, and returns the actual calculation inputs. Financial functions remain independent of React, DOM and WebSocket state.

## Files changed by this refactor

Paths below are relative to the repository root. “Modified” includes files that were already uncommitted or untracked when work began.

| Modified file | Reason |
| --- | --- |
| `frontend/app/page.tsx` | Scope the stable query client to the public homepage. |
| `frontend/app/api/analyze/route.ts` | Add server completion time to the existing response. |
| `frontend/app/globals.css` | Move three simple public layout rules to exact Tailwind utilities; format the affected public CSS block. Keep selectors, cascade and specialized/admin styles. |
| `frontend/components/StandaloneWorkspace.tsx` | Query observers, guarded snapshot lifecycle, stable handlers and zone inputs; remove render-time ref mutation and manual polling. |
| `frontend/components/BTCChart.tsx` | Narrow chart zone requirements to the two fields actually used and skip identical displayed candle/zone inputs with a focused memo comparison. Retain compatibility with existing Zone arrays and the chart lifecycle. |
| `frontend/components/MarketInsights.tsx` | Exact utilities for feed layout and order-book columns; preserve original JSX text boundaries and all existing user changes. |
| `frontend/lib/live-quote.ts` | Scoped quote context and external-store subscriptions for price consumers. |
| `frontend/lib/market-overview.ts` | Stronger provider validation and validated technical endpoint response; retain fetcher exports and existing calculations. |
| `frontend/lib/public-market.ts` | Timeframe union, candle validation, interval/gap checks, cancellation, classified transient errors and accurate body-retrieval timestamp. |
| `frontend/lib/remote-analysis.ts` | Validate the additional server snapshot contract and captured candles. |
| `frontend/lib/server/analysis.ts` | Preserve formulas; capture the reference cutoff before requests and return captured markets. Add a structure type annotation. |
| `frontend/lib/types.ts` | Add finite action/risk/priority/structure types and a narrowed public intent while retaining shared wire contracts. Format for readability. |
| `frontend/lib/use-market-overview.ts` | Query-backed feeds, visibility gating and stable derived feed objects. Preserve the non-polling `captureOverview` compatibility export. |
| `frontend/package.json` | Query dependency, browser-test tools and test scripts. |
| `frontend/package-lock.json` | Consistent dependency lock updates. |

| Created file | Purpose |
| --- | --- |
| `frontend/components/MarketQueryProvider.tsx` | Stable page-scoped QueryClient. |
| `frontend/components/MarketQuote.tsx` | Isolated header, price and delayed-quote subscribers using the original markup. |
| `frontend/lib/market-queries.ts` | Shared resource keys, fetch options and retry policy. |
| `frontend/lib/market-validation.ts` | Strict numeric/timestamp validation and typed HTTP errors. |
| `frontend/lib/quote-store.ts` | One cleaned-up WebSocket transport with conditional REST fallback. |
| `frontend/lib/analysis-snapshot.ts` | Typed acquisition/orchestration and deeply frozen, detached snapshots. |
| `frontend/tests/market-lifecycle.cjs` | Query, validation, cancellation, server-cutoff, route, snapshot and transport regression tests. |
| `frontend/playwright.config.cjs` | Local deterministic browser-test configuration. |
| `frontend/tests/browser/fixtures.cjs` | Fixed UTC time, real-formula deterministic report, candles and provider fixtures. |
| `frontend/tests/browser/harness.cjs` | Mock API/WebSocket boundaries and browser-only render instrumentation. |
| `frontend/tests/browser/lifecycle.spec.cjs` | Seven browser lifecycle/render regression tests. |
| `frontend/tests/browser/visual.cjs` | Twelve full-page before/after comparisons; fails on changed pixels or dimensions. |
| `frontend/tests/browser/render-baseline.cjs` | Measure the original source using the same 20-trade burst. |
| `docs/FRONTEND_REFACTOR_REVIEW.md` | This review report. |

No files were moved or removed by this refactor. The deletion of `frontend/lib/local-analysis.ts` predates this work and was preserved.

Generated, Git-ignored review material is in `artifacts/frontend-refactor/`: original source copies, the pre-source-refactor diff (including browser-test dependency additions), before/after PNGs, comparison JSON, test outputs, browser results and render evidence. The original source copy has its own temporary Next build and a node_modules junction to the existing frontend dependencies; it was used to reproduce baselines without rolling back the working tree. A local npm cache was also used.

## Cache and refresh policies

All keys start with `market`; candles include the timeframe. Identical consumers use the same QueryClient data and concurrent requests share a promise. Each fetcher consumes its cancellation signal. A timeframe switch changes the query key without carrying over the previous frame as placeholder data.

| Resource | Key suffix after `market` | Freshness / normal interval |
| --- | --- | --- |
| Candles | `BTCUSDT, candles, timeframe` | 5 seconds / 5 seconds |
| Spot book | `BTCUSDT, order-book` | 5 seconds / 5 seconds |
| Derivatives | `BTCUSDT, derivatives` | 30 seconds / 30 seconds |
| Technical direction | `BTCUSDT, technical` | 60 seconds / 60 seconds |
| CoinGecko | `BTC, fundamentals` | 5 minutes / 5 minutes |
| Sentiment | `BTC, sentiment` | 5 minutes / 5 minutes |
| Snapshot trade | `BTCUSDT, quote` | 5 seconds / explicit snapshot collection only |

Inactive query data is retained for 10 minutes (`gcTime`); retention does not extend freshness. Successful data stays visible on a background error using the existing warning presentation. Queries are disabled while hidden, collecting an analysis, or displaying a snapshot. Background polling is disabled. Normal focus/reconnect refetching remains freshness-aware.

There is at most one immediate retry, delayed by one second, for transient network failures, HTTP 408 and HTTP 5xx. Invalid payloads, non-transient HTTP errors and HTTP 429 are not immediately retried; the normal feed interval provides the next opportunity. Explicit snapshot feed collection uses the same cache and options.

Snapshot reuse also checks provider timestamps or actual depth collection time: book 15 seconds, derivatives 90 seconds, fundamentals 15 minutes, sentiment 48 hours. A stale provider timestamp triggers collection rather than blindly trusting a recent retrieval. Data still delayed or unavailable after collection is identified through the existing feed error/delayed UI. Slow-changing valid feeds are reused.

`staleTime` and polling intervals have different roles, consistent with the [TanStack Query defaults documentation](https://tanstack.com/query/latest/docs/framework/react/guides/important-defaults). No Redux, Zustand or validation framework was added.

## WebSocket and snapshot lifecycle

The quote store owns one transport per public workspace. Three small components subscribe to it; the form, report and workspace do not subscribe to trade messages. The stream validates symbol, finite positive price and integer event time, rejects older events, detects prices delayed over 15 seconds, reconnects after three seconds and cleans up all timers, listeners, fallback requests and connections. Hidden tabs close the stream and resume with one connection when visible.

REST trade fallback checks every five seconds only while the stream is disconnected, unavailable or stale. A genuinely healthy stream requires a recent WebSocket event, not just an open socket or a successful REST response. A healthy stream cancels an overlapping fallback request.

Submitting or refreshing an analysis stops transport immediately, disables automatic queries, and cancels in-flight market queries. A synchronous request guard prevents duplicate submissions. The server collects its six calculation timeframes at a single pre-acquisition cutoff; optional external feeds and a real latest trade are collected through the query cache. Snapshot charts use the returned server candles, not a second browser candle acquisition. The report reference price remains the latest closed five-minute candle; the frozen quote remains a separately timestamped actual trade.

The completed report, intent, candle maps, provider feeds and quote are cloned away from cache ownership and recursively frozen, then published in one state update. No new live value can overwrite them. Chart controls use captured timeframe data; an unavailable captured timeframe uses the existing unavailable-chart presentation and makes no live request.

Live Refresh still refetches the current chart. Snapshot Refresh repeats the last successful intent and replaces the complete snapshot only when ready. Editing form fields does not change that intent. A failed replacement retains the previous report and displays the existing analysis alert. An initial failure resumes live mode. BACK TO LIVE MARKET aborts any pending replacement and safely resumes live queries and a single stream. Late aborted work cannot overwrite the restored view. The local clock remains independent and continues updating.

## Timestamps, validation and contracts

The snapshot records server `referenceAt`, server `completedAt`, and browser `collectedAt` separately. Provider event/publication times remain in their own feeds. `Market.fetched_at` records body retrieval completion, `Feed.received` records the last successful query update, and candle opening/closing epochs remain explicit. Internal values use UTC milliseconds; visitor-local formatting is unchanged. Spot depth supplies a sequence ID rather than an exchange event time; its existing time field records actual collection. No exact historical synchronization between providers is implied.

The existing deterministic engine applies the same cutoff across frames and excludes candles whose close time reaches or exceeds that cutoff. The regression test deliberately advances acquisition across a candle boundary and confirms that a newly closed candle cannot leak into the earlier reference calculation. Charts retain the existing captured current-candle display; financial calculations use eligible closed candles only.

Validation rejects null/boolean/empty/array/object numeric coercion, non-finite values, nonpositive prices, negative volume, invalid integer epochs, duplicate or out-of-order candles, interval misalignment and gaps, inconsistent OHLC, duplicate/crossed book levels, invalid update IDs, wrong derivatives contracts, malformed funding/history, invalid sentiment and malformed technical direction. Overflowing derived provider values are rejected or marked unavailable rather than displayed as Infinity. Optional provider failures retain partial-data behavior and never manufacture zero-valued market facts.

Timeframe keys on captured markets are partial. Public intents and market structure values have finite unions. Shared admin/legacy Intent, Result and Context wire contracts remain compatible; TypeScript strict mode and compiler settings were not weakened.

## Measured rendering and validation

Render counts use browser-only React commit instrumentation on both the original source and the new production build. Reused Fiber nodes are excluded from counts; this is a deterministic render-count measurement, not a wall-clock benchmark.

| Same 20 trade events | Original | Refactored |
| --- | ---: | ---: |
| Form renders | 20 | 0 |
| Chart renders | 20 | 0 |
| Chart price-line effects | 20 | 0 |

The chart canvas survives data-only refreshes, and identical OHLC/volume/timestamp data does not redraw the chart. Support/resistance line inputs are memoized by price and type, including across replacement snapshots with unchanged levels. A separate browser test uses a real nonempty mocked support zone to verify stable line effects and canvas identity. Completed reports ignore late trade messages. Evidence is saved in `render-baseline.json` and `render-evidence.json`.

| Check | Result |
| --- | --- |
| Original baseline tests | 4 existing test files passed before refactoring |
| Final unit/integration suite | 12 passed; existing assertions unchanged |
| Browser regression suite | 7 passed |
| TypeScript | Passed with strict mode unchanged |
| Production build | Passed; public pages, docs, admin routes and Next API routes generated |
| Git whitespace check | Passed; Git emits its existing Windows line-ending notices |
| Visual comparison | See final comparison JSON and the result below |

Browser coverage includes hidden tabs, transport shutdown/restoration, frozen timeframes, independent clock updates, atomic Refresh, fresh/slow cache behavior, duplicate prevention, failure preservation, initial recovery, late response rejection, optional feed failure, missing captured frames, stable chart lines/canvas and trade render counts. The route integration test calls the actual Next POST handler with mocked upstream providers and verifies returned calculation inputs and timestamps.

Visual checks use Chromium, the same Pixelify font, DPR 1, fixed provider data, fixed UTC time and the Asia/Yerevan timezone. Viewports are 1440×1000, 900×1000 and 390×1000; screenshots capture the full document. They include live market, completed analysis, docs and admin login at every width. The baseline comes from an isolated copy of the original working source, including the user's uncommitted changes. No image masks are used. Software rendering and a fixed color profile remove GPU gradient dithering. Original text-node boundaries were preserved after the comparison exposed subtle glyph shifts introduced by JSX formatting.

All **12 comparisons passed with zero changed pixels and identical document dimensions**, without masks or pixel tolerances.

| View | Desktop | Tablet | Mobile |
| --- | ---: | ---: | ---: |
| Live market | 0 changed | 0 changed | 0 changed |
| Completed analysis | 0 changed | 0 changed | 0 changed |
| Docs | 0 changed | 0 changed | 0 changed |
| Admin login | 0 changed | 0 changed | 0 changed |

See `artifacts/frontend-refactor/after-comparison.json` and the `before/` / `after/` screenshot folders.

## Remaining limits and review decisions

- The public docs were deliberately left visually and textually unchanged. The existing paragraph claiming the main quote/chart continue live after analysis, and the chart-only Refresh troubleshooting sentence, now describe the old lifecycle. Updating those visible sentences needs your approval under the content-preservation requirement.
- The original completed-analysis layout overflows a 390px viewport to a 450px document width. That existing behavior is preserved in both baseline and final screenshots; no responsive redesign was introduced.
- Authenticated admin interactions were not exercised. Admin login screenshots match at all widths; admin code and admin-specific CSS were not changed.
- Provider outages/rate limits/geographic restrictions remain possible. Tests use deterministic mocks and do not claim an end-to-end successful live exchange or Jev session. Optional-provider degradation was tested.
- Query cache deduplication is scoped to one browser homepage. Existing Next server calculation/technical requests remain independent; no new cross-user server cache or external service was introduced.
- Returning six captured timeframes increases the analysis response size. The homepage First Load JS grows from the baseline 118 kB to 132 kB with Query; shared First Load JS remains 103 kB. The measured gains are fewer rerenders, suppressed healthy-stream fallback requests, controlled polling and cache reuse, not a smaller initial bundle.
- `npm audit` reported three existing dependency findings: Next (critical), source-map-js (high), and semver (moderate). Unrelated dependency upgrades were left outside this refactor. The existing Next/React versions were preserved.

## Run and inspect locally

The updated production build is available from the local review server at **http://127.0.0.1:3101** while that process remains running. The temporary original-source server is stopped after validation.

For development in PowerShell:

```powershell
cd C:\Users\EliteBook\Desktop\PriceActioner\frontend
npm.cmd ci --cache .npm-cache
npm.cmd run dev
```

Open http://localhost:3000. Inspect the live view, submit a plan, change captured chart timeframes, edit the form and use Refresh (it should retain the prior successful intent), then select BACK TO LIVE MARKET. Network tools should show no live polling/stream during the frozen report, apart from independent clock synchronization.

For checks:

```powershell
npm.cmd run test
npm.cmd run typecheck
npm.cmd run build
npm.cmd run start -- --hostname 127.0.0.1 --port 3101
```

In a second PowerShell terminal, browser checks default to port 3101. This machine's existing Chromium was used rather than downloading a browser:

```powershell
$env:PLAYWRIGHT_CHROMIUM_EXECUTABLE='C:/Users/EliteBook/AppData/Local/ms-playwright/chromium-1255/chrome-win64/chrome.exe'
npm.cmd run test:browser
npm.cmd run test:visual
```

On a different machine, install Playwright's matching Chromium or point the same variable at an installed Chromium executable. `TEST_BASE_URL` can override the target URL. Visual checks require the local baseline PNGs in `artifacts/frontend-refactor/before`; those review artifacts are intentionally Git-ignored.

## Final working tree

No commit, push, PR, deployment, production settings change, stash or reset was performed. Existing uncommitted changes remain. `README.md`, `.env.example`, docs page, ResultPanels, Next configuration, existing test assertions and untouched server modules retain the user's initial work. The review report is a new untracked file.

```text
 M README.md
 M frontend/.env.example
 M frontend/app/docs/page.tsx
 M frontend/app/globals.css
 M frontend/app/page.tsx
 M frontend/components/BTCChart.tsx
 M frontend/components/MarketInsights.tsx
 M frontend/components/ResultPanels.tsx
 M frontend/components/StandaloneWorkspace.tsx
 M frontend/lib/live-quote.ts
 D frontend/lib/local-analysis.ts
 M frontend/lib/market-overview.ts
 M frontend/lib/public-market.ts
 M frontend/lib/types.ts
 M frontend/lib/use-market-overview.ts
 M frontend/next.config.ts
 M frontend/package-lock.json
 M frontend/package.json
 M frontend/tests/local-analysis.cjs
 M frontend/tests/market-overview.cjs
?? docs/FRONTEND_REFACTOR_REVIEW.md
?? docs/STATELESS_VERCEL.fa.md
?? frontend/app/api/
?? frontend/components/MarketQueryProvider.tsx
?? frontend/components/MarketQuote.tsx
?? frontend/lib/analysis-snapshot.ts
?? frontend/lib/market-queries.ts
?? frontend/lib/market-validation.ts
?? frontend/lib/quote-store.ts
?? frontend/lib/remote-analysis.ts
?? frontend/lib/server/
?? frontend/playwright.config.cjs
?? frontend/tests/browser/
?? frontend/tests/market-lifecycle.cjs
?? frontend/tests/server-analysis.cjs
?? "is mode by default'"
?? "is workstation'"
?? "tandalone market insights'"
```
