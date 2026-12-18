# Report lifecycle correction — local review

Work remains on `review/frontend-optimization`, based on `8a79609`. Main remains at `c3cbdb1`. No commit, push, merge or deployment was performed. The three unrelated, pre-existing untracked root files were left untouched.

## Investigation and confirmed causes

The current source was compared with main across the workspace, MarketInsights, ResultPanels, acquisition/query/snapshot code and Next server routes.

1. **Conditional rendering removed independent information.** With a successful result, MarketInsights changed the independent gauge to the plan gauge and omitted the 1H/4H/1D structure/RSI rows, missing-frame notice and technical attribution. Those result-dependent branches already existed on main. The requested combined report now retains both independent information and plan interpretation.
2. **The optimized snapshot discarded technical data.** `collectSnapshot` explicitly assigned `technical.data: null`. Restoring only the JSX would still leave independent direction unavailable. The new response includes the real independent calculation.
3. **Scrolling skipped earlier report panels.** Both main and the reference implementation scrolled to `#results`, below MarketInsights. With native scrolling, the overview began approximately 1,473px, 1,724px and 2,396px above the viewport at desktop, tablet and mobile widths. The overview DOM was still present, but off-screen. Existing tests replaced `scrollIntoView` with a no-op and missed this behavior.
4. **A real same-origin localhost request failed with HTTP 403.** Before editing, `127.0.0.1:3101` failed the origin check while `localhost:3101` succeeded. Next's normalized request URL and the actual Host could differ. Origin validation now checks against the request Host and URL protocol, retaining rejection of foreign origins. Direct route tests cover both accepted local Host and rejected foreign Origin.
5. **A malformed successful response could crash presentation.** Injecting HTTP 200 data with missing primary momentum reproduced `Cannot read properties of undefined (reading 'rsi14')` and a full client error page. This confirms a validation gap under malformed input. The genuine successful provider response did not exhibit that corruption; it is not claimed as an observed upstream-provider failure.

There was no evidence implicating React.memo or TanStack Query. Existing memoization, query keys, cache ownership and transport isolation were retained.

Reproduction evidence: `artifacts/lifecycle-correction/reproduction.json`, `origin-investigation.json`, `malformed-before.json`, and the `before/` screenshots.

## Final lifecycle and report contents

**LIVE → ANALYZING → FROZEN.** Before success, the header, usage banner, form, live quote/chart, status and footer remain. No report containers, headings or report-only placeholder panels are rendered, and hidden report feeds do not poll.

Starting analysis immediately stops the quote transport, pauses chart polling and cancels incompatible requests. The submitted intent is captured. Required calculations and optional context settle into one detached, recursively frozen snapshot, published in one state update.

The completed report contains:

- BEFORE YOU DECIDE / Inside the BTC market and the separate plan heading.
- KEY STATS: capitalization, diluted capitalization, circulating/max/total supply, Binance perpetual open interest and five-minute change, liquidation availability, funding and next funding time, coverage explanations and sources.
- MARKET MOOD: independent direction, daily Fear & Greed, 1H/4H/1D structures and RSI, technical and sentiment sources, provider timestamps, missing-frame notices and limitations.
- A distinctly labeled plan confirmation area with the existing horizon gauge, entry/exit/holding explanations and risk-preference guidance.
- ORDER BOOK: spread in USDT/bps, bids/asks, existing depth visualization, shares, notional totals, liquidity interpretation and collection/source information.
- The existing Jev assessment, calculated risk, analysis result, scenarios, support/resistance, momentum, volume, technical evidence, thesis and volatility/event panels.

Stats, sentiment and book sections are each rendered once. Missing liquidations remain **Unavailable**, never zero. Frozen chart/book captions identify captured data rather than claiming five-second refreshes.

Refresh uses the last successful intent. ANALYZE BTC uses current form values. Both keep the entire previous report mounted and visible until a complete replacement is ready; failures retain it. Initial failure returns to LIVE with no report. BACK TO LIVE cancels pending replacement work, clears all report sections, preserves the form and safely restores one stream and necessary live polling. No page reload is used.

The first successful report scrolls to `#completed-report`. Replacement operations, form edits, clock updates and timeframe switches do not trigger automatic scrolling. Native scrolling is tested at all three widths, with the report beginning landing 20px from the viewport top and MarketInsights in view.

## Data, validation and cache behavior

The server's existing `measure` formulas are unchanged. Acquisition measures each captured timeframe once. The plan report and independent overview reuse those same measurements and the same pre-acquisition cutoff. Independent weights remain **1H 20%, 4H 50%, 1D 30%**, with missing weights neutral. Available frames survive partial failure; complete independent unavailability returns null and an honest unavailable presentation. No extra Binance acquisition or `/api/technical` request is issued to populate a frozen report. The existing technical endpoint delegates to the same shared aggregation.

Snapshot contracts retain submitted intent, result, actual trade quote, partial timeframe candle maps, all market feeds, independent technical data, source times, reference time, server completion time and browser collection time. The local clock remains independent. Source-specific times are preserved; no simultaneous historical event time is fabricated.

Existing Query policies remain: candles/book 5 seconds, derivatives 30 seconds, technical direction 60 seconds where used, fundamentals/sentiment 5 minutes, and inactive cache retention 10 minutes. Snapshot collection reuses eligible cache entries and checks actual provider/collection age. Slow valid feeds are reused across Refresh. Hidden report feeds have no live observers in this page flow. Frozen UI reads the detached snapshot rather than mutable query data; tests update the cache and deliver late socket messages without changing the report.

The standalone response boundary checks nested fields actually consumed by presentation, submitted-intent consistency, numeric domains, timeframes, risk data, scenarios, source/reference/completion times, candle normalization/freshness, required closed-candle counts and reference-price consistency. Invalid required data is rejected before publication. Malformed optional technical/Jev data becomes an explicit unavailable state, preserving valid calculations. Required provider failure messages retain the resource and HTTP/timeout reason. Cancellation is distinct from errors and does not overwrite a newer report.

The analysis HTTP call has a 55-second deadline; overall collection has a 60-second deadline, including Query requests paused offline. A regression test explicitly pauses queries offline and verifies cancellation at the overall deadline. Individual provider timeouts and existing retry policies remain in place.

## Files changed

| File | Change |
| --- | --- |
| `frontend/components/StandaloneWorkspace.tsx` | Conditional coherent report section, first-report scrolling, no hidden-feed observers, frozen caption/header state. |
| `frontend/components/MarketInsights.tsx` | Restore independent information alongside plan interpretation; preserve stats/book/source content and honest frozen wording. |
| `frontend/components/MarketQuote.tsx` | Frozen header status using the existing header design. |
| `frontend/app/globals.css` | One scoped rule preserving the original report grid and scroll margin under its new wrapper. |
| `frontend/lib/server/analysis.ts` | Reuse captured measurements for both calculations; include independent overview and provider failure diagnostics. Existing indicator/risk/plan formulas unchanged. |
| `frontend/lib/server/technical.ts` | Reuse the shared measurement aggregation. |
| `frontend/app/api/analyze/route.ts` | Correct local Host/origin comparison and report cancellation/provider errors. |
| `frontend/lib/analysis-snapshot.ts` | Snapshot technical data, necessary standalone response types, overall deadline. |
| `frontend/lib/remote-analysis.ts` | Validate unknown response before publication, required candle/reference consistency, HTTP deadline. |
| `frontend/lib/analysis-response.ts` **new** | Focused nested standalone response validator, including safe optional-data degradation. |
| `frontend/tests/market-lifecycle.cjs` | Host/origin/cancellation tests and updated complete response fixtures. |
| `frontend/tests/market-overview.cjs` | Replace the old expectation that independent content disappears with the requested restored-content assertions. Existing other assertions retained. |
| `frontend/tests/report-response.cjs` **new** | Nested corruption, optional degradation, independent weighting/partial failure, six-request acquisition, rate limits and offline deadline tests. |
| `frontend/tests/browser/fixtures.cjs` | Complete deterministic responses using actual engine calculations, including coherent replacement data. |
| `frontend/tests/browser/harness.cjs` | Optional native scrolling and test-only cache access; retain existing transport/render instrumentation. |
| `frontend/tests/browser/lifecycle.spec.cjs` | Intentional visibility/wording expectations and complete replacement fixtures; retain existing lifecycle/render assertions. |
| `frontend/tests/browser/report-flow.spec.cjs` **new** | Completed report, native scroll, form reanalysis, cache isolation, malformed responses and partial/unavailable technical data. |
| `frontend/tests/browser/report-visual.cjs` **new** | Screenshot new flow and compare unaffected regions against existing baselines. |
| `frontend/package.json` | Point the existing visual-check command at the new authorized-flow comparison. No dependencies added or changed. |
| `docs/REPORT_LIFECYCLE_REVIEW.md` **new** | This report. |

ResultPanels, AnalysisForm, BTCChart, query policies, quote transport implementation, shared admin contracts, Python/FastAPI, Redis, authentication, database architecture and credentials were not changed. No files were deleted or moved.

## Validation

| Check | Final result |
| --- | --- |
| `npm.cmd run typecheck` | Passed, strict settings unchanged |
| `npm.cmd test` | **18 passed**, no skips |
| `npm.cmd run test:browser` | **15 passed**, including native scroll at 1440/900/390px |
| `npm.cmd run build` | Passed, Next.js 15.5.26 production build |
| `npm.cmd run test:visual` | Passed: **zero changed pixels in all 9 unaffected-region comparisons** |
| Actual localhost browser analysis | **HTTP 200, complete report committed, all three technical frames, no runtime errors** |
| Existing render-count regression | 20 trade updates cause **0 form renders, 0 chart renders, 0 line effects**; canvas preserved |
| `git diff --check` | Passed; standard Windows line-ending notices only |

The full before/after report screenshots intentionally differ because visibility, content restoration and report ordering were authorized. Pixel comparisons cover the unchanged main interface and complete docs/admin-login pages at each width, not the newly restored report area. No tolerance or masking is used for those comparisons. The complete new report was inspected and its contents asserted separately.

Actual public feed access succeeded in the final localhost browser run. Source notes displayed CoinGecko, Binance perpetual, independent direction, Alternative.me and spot-book timestamps. The only failed network entries were the two intentionally aborted live trade/candle requests at analysis start. **Jev was not configured**; this validates its unavailable UI, not a real successful Jev request. Mocked tests separately cover malformed Jev data.

Logs and evidence: `artifacts/lifecycle-correction/unit-tests.txt`, `typecheck.txt`, `build.txt`, `browser-results.json`, `visual-comparison.json`, `render-evidence.json`, and `live-after.json`.

## Screenshots

| Viewport | Before live | Before analysis | New live | New complete report |
| --- | --- | --- | --- | --- |
| Desktop 1440px | [PNG](../artifacts/lifecycle-correction/before/1440-live.png) | [PNG](../artifacts/lifecycle-correction/before/1440-analysis.png) | [PNG](../artifacts/lifecycle-correction/after/1440-live.png) | [PNG](../artifacts/lifecycle-correction/after/1440-analysis.png) |
| Tablet 900px | [PNG](../artifacts/lifecycle-correction/before/900-live.png) | [PNG](../artifacts/lifecycle-correction/before/900-analysis.png) | [PNG](../artifacts/lifecycle-correction/after/900-live.png) | [PNG](../artifacts/lifecycle-correction/after/900-analysis.png) |
| Mobile 390px | [PNG](../artifacts/lifecycle-correction/before/390-live.png) | [PNG](../artifacts/lifecycle-correction/before/390-analysis.png) | [PNG](../artifacts/lifecycle-correction/after/390-live.png) | [PNG](../artifacts/lifecycle-correction/after/390-analysis.png) |

Also saved: [real provider report](../artifacts/lifecycle-correction/real-analysis.png), plus docs/admin-login screenshots at all widths in `after/`.

## Performance and remaining limits

- Hidden report-only REST polling is eliminated; only chart, quote and independent clock traffic is necessary before analysis. Independent technical data adds no extra candle requests. Existing efficient chart/quote rendering is retained.
- First Load JS is **133 kB**, versus **132 kB** at the reference optimization, mainly reflecting stronger response validation. Shared First Load JS remains 103 kB. No wall-clock performance benchmark was claimed.
- The pre-existing mobile technical-evidence overflow remains visible in both old and new report layouts. It was not redesigned within this scope.
- Authenticated admin interactions were not exercised. Admin code is untouched and login screenshots match exactly.
- The existing public guide text still describes the older pre-analysis overview flow. It was left unchanged because this task authorizes report flow/content and status corrections rather than a separate guide rewrite.
- Screenshots and diagnostic artifacts are local and Git-ignored; they are available for this local review.

## Local inspection

The updated production application is running at **http://127.0.0.1:3101**. Submit a plan, inspect the report beginning, edit the form, use Refresh to repeat the prior successful intent, or ANALYZE BTC to use the edited values. BACK TO LIVE MARKET hides the report and resumes live updates.

To run manually in PowerShell:

```powershell
cd C:\Users\EliteBook\Desktop\PriceActioner\frontend
npm.cmd run dev
```

Browser/visual checks target port 3101 by default. This machine uses:

```powershell
$env:PLAYWRIGHT_CHROMIUM_EXECUTABLE='C:/Users/EliteBook/AppData/Local/ms-playwright/chromium-1255/chrome-win64/chrome.exe'
npm.cmd run test:browser
npm.cmd run test:visual
```

All changes remain uncommitted for review. Main is untouched. No further action will be taken without your instruction.
