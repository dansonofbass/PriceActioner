# priceactioner

Current deployment: **stateless Next.js server analysis + TypeSafe Jev**, in one Vercel project rooted at `frontend`. Calculations and the technical overview run in server-only modules behind `/api/analyze` and `/api/technical`. The browser submits only the plan. No database, analysis history, quota storage or external Python backend is used by this deployment.

Set private `TYPESAFE_API_KEY` and optional `JEV_MODEL=jev-latest` in Vercel, then redeploy. Never prefix the key with `NEXT_PUBLIC_`. Missing keys or provider failures are shown explicitly; no AI recommendation is fabricated. Risk metrics describe unleveraged BTC exposure and structural invalidation, not probabilities of profit or account-risk percentages.

**[Current Persian deployment instructions](docs/STATELESS_VERCEL.fa.md)** cover the existing Vercel project, local configuration, risk formulas, provider privacy and verification. Older deployment instructions below and in other guides describe the archived Python/Redis setup and must not be used for this deployment.

Validate from `frontend`: `node tests/local-analysis.cjs`, `node tests/server-analysis.cjs`, `node tests/market-overview.cjs`, `node tests/visitor-time.cjs`, and `npm.cmd run build`.

---

## Archived implementation notes

# priceactioner

**Current default: browser analysis.** Run `cd frontend` then `npm.cmd run dev` and open http://127.0.0.1:3000. The public homepage runs analysis locally without Python, Redis, a quota service or an AI API. It displays Binance BTCUSDT spot trades via WebSocket with a REST fallback, candles from 5m to 1w, and a report using closed candles: structure, confirmed-pivot zones, RSI/EMA/MACD, ATR, volume, scenarios, invalidation and evidence shares. These shares are heuristic, not calibrated probabilities; no AI model is connected. Reports are snapshots and are refreshed by submitting the form again. The complete English user guide is at `/docs`. Optional legacy backend/admin functionality requires `NEXT_PUBLIC_APP_MODE=full`; the homepage remains browser-based.

The chart is followed by three public overview windows: Key Stats (CoinGecko supply/valuation and Binance BTCUSDT perpetual OI/funding), Order Book (Binance spot, 20 levels each side, 5-second snapshots), and Market Mood (independent technical-direction and Alternative.me Fear & Greed gauges). Submitting a plan replaces the overview with a timestamped decision snapshot, action-specific liquidity explanations and horizon-specific confirmation conditions; the full report follows. Missing feeds stay explicitly unavailable. FDV is calculated as CoinGecko USD reference price times maximum supply. OI is Binance BTCUSDT only, valued in USDT using mark price. Complete 24h liquidation totals are not provided by these public feeds and require an aggregate-data provider; they are never hard-coded or presented as zero.

Validate with `cd frontend` then `node tests/local-analysis.cjs`, `node tests/market-overview.cjs`, `node tests/visitor-time.cjs`, `npm.cmd run typecheck` and `npm.cmd run build`. Tests cover calculations, depth aggregation, missing/stale data, funding units, and server rendering of all four decision views. The older backend description below documents the optional legacy service, not the current public homepage. Public Binance endpoints follow https://developers.binance.com/docs/binance-spot-api-docs/faqs/market_data_only .

For sharing a source-only ZIP and deploying this exact project: [Persian deployment guide](docs/DEPLOYMENT.fa.md). Run `python scripts/make_source_zip.py` from the root to package code without credentials, local databases or installed dependencies.

Milestone 1: a BTC/USDT market-analysis workstation with a Next.js frontend, deterministic Python engine, JSON/Redis document storage, and authenticated admin inspection. No SQL database is required. **Jev is locked to `disabled`.** No trade execution, exchange accounts, wallet connections, or Binance credentials exist in this application.

## Run locally (Windows / PowerShell)

From the repository root:

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r backend/requirements.txt
cd frontend
npm.cmd ci
cd ..\backend
..\.venv\Scripts\python.exe setup_admin.py
..\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000
```

In a second terminal:

```powershell
cd frontend
npm.cmd run dev
```

Open **http://localhost:3000**. Admin: **http://localhost:3000/admin/login**.

Simple Persian walkthrough: **http://localhost:3000/docs** or [the user guide](docs/USER_GUIDE.fa.md). After submitting, open **REQUEST.PREVIEW → FULL REQUEST** to inspect/copy the exact local state/questions payload without admin login.

Public users have **3 successful analyses per UTC day**, persisted in document storage and identified by an HttpOnly browser cookie. Concurrent requests reserve quota atomically; ordinary failures refund it. This is a per-browser MVP allowance, not verified per-person enforcement: another browser or cleared cookies can bypass it. A strict per-person quota requires user accounts. Chart refreshes, docs and preview inspection do not consume analysis quota.

The interactive admin setup asks for your username and password, writes only the salted password hash to document storage, and generates a session-signing secret in ignored `backend/.env`. Run it again to reset an admin password and revoke that admin's sessions. Restart the backend after setup. You can alternatively populate `ADMIN_USERNAME`, `ADMIN_PASSWORD`, and `ADMIN_SECRET_KEY` using environment variables for first-run bootstrap; records never store a plaintext password. There is no default password. Public analysis works before admin setup.

Python 3.11+ and Node 20.9+ are required. The build was tested with Python 3.14 and Node 24. Keep the backend's working directory at `backend` so `.env` and the local data path resolve consistently. In shells with strict cache permissions, use `pip install --no-cache-dir ...` and `npm.cmd ci --cache .npm-cache`.

## Verify

```powershell
cd backend
..\.venv\Scripts\python.exe -m pip install -r requirements-dev.txt
..\.venv\Scripts\python.exe -m pytest -q
cd ..\frontend
npm.cmd run build
npm.cmd audit
```

Tests use fixed synthetic fixtures, isolated temporary JSON storage and a Redis emulator running the actual Lua scripts. They never require Binance or send Jev requests. They independently check RSI/EMA/MACD/ATR recurrences, normalization, confirmed pivots, future-cutoff invariance, structures, zone strength, breakouts, volume, horizons, alignment, invalidation, context generation, sessions, CSRF, history, logs, failures and concurrent quota reservations across storage instances. Redis emulator tests do not replace a live Upstash deployment smoke test.

## Workspaces

- `/`: structured intent form; Binance candles and volume; deterministic results; support/resistance; momentum; volume; volatility; evidence breakdown; structural invalidation.
- `/docs`: a simple Persian form/output/request-preview walkthrough, with an educational example.
- `/api/usage`: this browser's remaining daily allowance and UTC reset time.
- `/admin/login`: admin-only session login.
- `/admin`: overview, raw arrays and normalized candles, indicators, short/major pivots, S/R score components, horizon simulator, context JSON/readable/source map, unsent Jev draft, paginated history/logs, and configuration snapshots.
- `/api/health`: backend/database status, observed Binance status, engine version, and Jev status without secrets.
- `/api/docs`: development-only FastAPI endpoint documentation.

Frontend API requests use a same-origin Next.js rewrite to `BACKEND_URL` (default `http://127.0.0.1:8000`). Use `PUBLIC_ORIGIN` for the browser origin, default `http://localhost:3000`; mutation requests with another Origin are rejected. The admin shortcut is hidden in production unless `NEXT_PUBLIC_SHOW_ADMIN=true`.

## Calculation contract

All timestamps and cutoffs are UTC milliseconds. Candle-based analysis receives normalized `Candle` objects and `cutoff_timestamp`; open candles and candles closing after the cutoff are excluded. Derived modules such as market structure and confluence receive only those filtered outputs. Pivots require 5/5 or 20/20 confirmation bars, including the full right side. Equal extrema are not pivots. Structure is based on the last two major highs/lows, with HH/HL bullish, LH/LL bearish, contracting highs/lows range, and otherwise transition.

The chart may show the current open candle; analysis uses closed candles. The result reference price comes from the most granular available closed candle and is explicitly labeled separately from the chart snapshot. Market snapshots cache for only 15 seconds; failed requests never fall back to stale cached data. Quote refresh is manual. Missing primary timeframes stop analysis; missing other timeframes produce PARTIAL DATA and zero directional alignment contribution without reweighting.

`backend/app/config.py` centralizes weights, horizons, pivot windows, ATR clustering, volume/volatility thresholds, and zone score caps. Every saved analysis includes the version, cutoff, config snapshot, context, technical traces, unsent Jev draft, and no user identity.

See [calculation details](docs/CALCULATIONS.md) for formulas, assumptions, and source references. The source map is also visible in admin. Evidence scores are heuristics, not calibrated probabilities. Risk profile, priority, entry price, and intended action are preserved in the context; they do not alter objective market measurements or manufacture a personalized buy/sell recommendation.

## Jev boundary

`JEV_MODE=disabled` is required. Setting `preview` or `live` causes startup validation to fail. The admin can inspect generated state, six static typed questions, draft serialization, character count, and approximate tokens. The payload is a **local inspection draft**, not a verified live TypeSafe contract. There is no send button, live client, or automatic external AI call. Milestones 2 and 3 remain intentionally unimplemented.

## Brand and reference

The supplied `frontend/public/brand/priceactioner-logo.png` is used without alteration. Missing brand imagery falls back to lowercase **priceactioner** text. The visual reference at `frontend/public/reference/ui-reference.png` guides the dotted blue desktop, compact black title bars, grayscale windows, inset edges and hard shadows; it is not rendered in the product. Pixelify Sans is loaded by `next/font/google` with weights 400, 600 and 700; the chart uses the same font. The supplied PixelPurl file is retained but is not active. Market gauges and order-book bars are monochrome. The footer synchronizes time with Binance and formats it in each visitor's device timezone, with a device-clock fallback.

The icon-only asset has not been supplied. Put the supplied icon at `frontend/app/icon.png` to enable the Next.js favicon; it is deliberately not regenerated or extracted from the full logo.

## Storage and deployment

Local development uses locked JSON files under ignored `backend/data/`; existing local admin credentials and records are preserved. Production uses `STORAGE_BACKEND=redis` and Upstash Redis over HTTPS with two private variables: `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN`. MongoDB, SQL and database network allowlists are no longer part of deployment.

Redis retains at most 100 recent analyses and 2,000 recent log events, each for at most seven days. Analysis documents are compressed losslessly. Sessions expire after eight hours; daily counters after two days (quota keys still reset at midnight UTC); login attempt counters after ten minutes. Admin hashes persist without automatic expiry. This is recent inspection history, not a permanent archive. Local JSON does not automatically expire records.

Quota reservations/refunds use atomic Redis Lua scripts shared by serverless instances. Keep Redis eviction disabled so memory pressure does not silently discard quota/authentication state. On a storage outage, quota-dependent analysis and login fail closed with an error, without falling back to an unreliable in-memory counter. Best-effort log recording does not itself stop market calculations; logs during an outage may be absent.

The admin `FORM.PROMPT` panel shows the original form, calculated readable context, structured state/questions and exact serialized request. Select an item in HISTORY to inspect that record, and use SHOW SELECTED ANALYSIS LOGS in LOGS to filter its events. Jev requests remain unsent; live integration is a future step.

Deploy this repository as two Vercel projects: `frontend` (Next.js) and `backend` (FastAPI). Backend uses the production environment file prepared privately as `backend/.env.production`; it is excluded from Git and source ZIPs. The two Redis values must be filled from the user's Upstash service. No external Redis account/service is created by this code change. Backend PUBLIC_ORIGIN is `https://price-actioner.vercel.app`; frontend BACKEND_URL is `https://price-actioner-api.vercel.app`. Changing frontend environment variables requires a rebuild/redeploy.

`/api/health` stays reachable when Redis is missing or unavailable, reporting storage OFFLINE with a safe diagnostic. A configured environment and live smoke test are still required. First successful admin login bootstraps the admin hash in Redis from ADMIN_USERNAME/ADMIN_PASSWORD; the secret must remain stable. Existing admin hashes are never replaced by bootstrap. Optional `upload_records.py --confirm` imports local history/logs only into the bounded Redis history; without --confirm it only previews counts.

Follow [the complete Persian deployment guide](docs/DEPLOYMENT.fa.md) for setup, push, environment values and verification.

Experimental market-analysis software. Technical and model assessments are informational and are not financial advice.
