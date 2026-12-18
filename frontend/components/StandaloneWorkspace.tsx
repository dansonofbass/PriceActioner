"use client";
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import dynamic from "next/dynamic";
import LocalClock from "./LocalClock";
import { QuoteHeader, MarketPrice, QuoteNotice } from "./MarketQuote";
import RetroWindow from "./RetroWindow";
import AnalysisForm from "./AnalysisForm";
import { timeframes, type Timeframe } from "@/lib/public-market";
import { candleOptions } from "@/lib/market-queries";
import ResultPanels from "./ResultPanels";
import {
  collectSnapshot,
  type AnalysisSnapshot,
} from "@/lib/analysis-snapshot";
import { QuoteProvider } from "@/lib/live-quote";
import { createQuoteStore } from "@/lib/quote-store";
import { usePageVisible } from "@/lib/use-market-overview";
import MarketInsights from "./MarketInsights";
import type { Intent } from "@/lib/types";
const BTCChart = dynamic(() => import("./BTCChart"), {
  ssr: false,
  loading: () => <div className="chart-empty">LOADING CHART…</div>,
});

const StableForm = memo(AnalysisForm);
const StableResults = memo(ResultPanels);
const StableInsights = memo(MarketInsights);

export default function StandaloneWorkspace() {
  const client = useQueryClient();
  const [tf, setTf] = useState<Timeframe>("5m");
  const [snapshot, setSnapshot] = useState<AnalysisSnapshot | null>(null);
  const [busy, setBusy] = useState(false),
    [analysisError, setAnalysisError] = useState("");
  const [quoteStore] = useState(createQuoteStore);
  const visible = usePageVisible(),
    live = !busy && !snapshot;
  const query = useQuery({ ...candleOptions(tf), enabled: live && visible });
  const market = snapshot ? snapshot.markets[tf] : query.data;
  const result = snapshot?.result ?? null;
  const loading = snapshot ? false : query.isFetching || query.isPending;
  const error = snapshot
    ? market
      ? ""
      : "This timeframe was unavailable at analysis time."
    : (query.error?.message ?? "");
  const levels = result?.context.support_resistance[tf];
  const supportPrice = levels?.nearest_support?.midpoint,
    supportType = levels?.nearest_support?.zone_type;
  const resistancePrice = levels?.nearest_resistance?.midpoint,
    resistanceType = levels?.nearest_resistance?.zone_type;
  const zones = useMemo(
    () =>
      [
        supportPrice != null && supportType
          ? { midpoint: supportPrice, zone_type: supportType }
          : null,
        resistancePrice != null && resistanceType
          ? { midpoint: resistancePrice, zone_type: resistanceType }
          : null,
      ].filter((zone) => zone != null),
    [supportPrice, supportType, resistancePrice, resistanceType],
  );
  const analysisController = useRef<AbortController | null>(null);
  const reportSection = useRef<HTMLElement | null>(null);
  const hasReport = !!snapshot;
  useEffect(
    () => () => {
      analysisController.current?.abort();
      quoteStore.stop();
    },
    [quoteStore],
  );
  useEffect(() => {
    if (!hasReport) return;
    const timer = setTimeout(
      () =>
        reportSection.current?.scrollIntoView({
          behavior: "smooth",
          block: "start",
        }),
      100,
    );
    return () => clearTimeout(timer);
  }, [hasReport]);
  const analyze = useCallback(
    async (intent: Intent) => {
      if (analysisController.current) return;
      const current = new AbortController();
      analysisController.current = current;
      quoteStore.stop();
      setBusy(true);
      setAnalysisError("");
      try {
        const captured = await collectSnapshot(
          client,
          intent,
          quoteStore.getSnapshot(),
          current.signal,
        );
        if (!current.signal.aborted) setSnapshot(captured);
      } catch (error) {
        if (!current.signal.aborted)
          setAnalysisError(
            error instanceof Error ? error.message : "Analysis unavailable.",
          );
      } finally {
        if (analysisController.current === current) {
          analysisController.current = null;
          if (!current.signal.aborted) setBusy(false);
        }
      }
    },
    [client, quoteStore],
  );
  const returnToLive = useCallback(() => {
    analysisController.current?.abort();
    analysisController.current = null;
    setBusy(false);
    setSnapshot(null);
    setAnalysisError("");
  }, []);
  function refresh() {
    if (busy) return;
    if (snapshot) void analyze(snapshot.intent);
    else void query.refetch({ cancelRefetch: false });
  }
  return (
    <QuoteProvider
      store={quoteStore}
      enabled={live && visible}
      captured={snapshot?.quote}
    >
      <QuoteHeader frozen={!!snapshot} />
      <main className="workspace">
        <div className="usage-banner">
          <div>
            <strong>MARKET FIRST. THEN YOUR DECISION.</strong>
            <p>
              Explore live liquidity, key stats and sentiment. Complete your
              plan to see what the evidence means for your decision.
            </p>
          </div>
          <a className="guide-button" href="/docs">
            USER GUIDE ↗
          </a>
        </div>
        <div className="main-grid">
          <div className="plan-column min-w-0" id="plan">
            <StableForm
              onSubmit={analyze}
              busy={busy}
              note="YOUR PLAN / MARKET EVIDENCE / CLEAR SCENARIOS"
            />
          </div>
          <div className="market-column">
            <RetroWindow title="MARKET.BTC" status="BINANCE / SPOT">
              <MarketPrice
                previousClose={market?.candles.at(-2)?.close}
                timeframe={tf}
              />
              <div className="chart-toolbar">
                <div className="timeframes" aria-label="Chart timeframe">
                  {timeframes.map((value) => (
                    <button
                      key={value}
                      aria-pressed={tf === value}
                      className={tf === value ? "active" : ""}
                      onClick={() => setTf(value)}
                    >
                      {value.toUpperCase()}
                    </button>
                  ))}
                </div>
                <button disabled={loading || busy} onClick={refresh}>
                  REFRESH ↻
                </button>
              </div>
              {market ? (
                <BTCChart key={tf} candles={market.candles} zones={zones} />
              ) : (
                <div className="chart-empty" role="status">
                  <strong>
                    {loading ? "FETCHING BTC DATA…" : "MARKET DATA UNAVAILABLE"}
                  </strong>
                  <p>
                    {loading
                      ? "Loading Binance public candles and volume."
                      : error}
                  </p>
                  {!loading && (
                    <a className="guide-button" href="/docs">
                      USER GUIDE
                    </a>
                  )}
                </div>
              )}
              {error && market && (
                <p role="alert">
                  Update failed. Showing the last successful snapshot. {error}
                </p>
              )}
              <div className="chart-caption">
                <span>
                  PRICE + VOLUME · {market?.candles.length || 0} CANDLES
                </span>
                <span>
                  {snapshot
                    ? "YOUR TIMEZONE / FROZEN SNAPSHOT"
                    : "YOUR TIMEZONE / REFRESH 5S"}
                </span>
              </div>
            </RetroWindow>
            <RetroWindow
              title="ANALYSIS.STATUS"
              status={busy ? "PROCESSING" : result ? "COMPLETE" : "READY"}
            >
              <p role="status" aria-live="polite">
                {busy
                  ? "Fetching fresh Binance candles and analyzing six timeframes..."
                  : result
                    ? "Your complete analysis is below. Analyze again to refresh the report."
                    : "Fill in your plan and select ANALYZE BTC."}
              </p>
              {analysisError && (
                <p role="alert" className="notice error">
                  {analysisError}{" "}
                  <a className="guide-button" href="/docs">
                    USER GUIDE
                  </a>
                </p>
              )}
            </RetroWindow>
            <QuoteNotice />
          </div>
        </div>
        {snapshot && (
          <section
            id="completed-report"
            ref={reportSection}
            aria-label="Completed analysis report"
          >
            <StableInsights
              overview={snapshot.overview}
              result={snapshot.result}
              onReset={returnToLive}
            />
            <StableResults result={snapshot.result} />
          </section>
        )}
        <footer>
          <div className="system-bar">
            <span>
              MARKET:{" "}
              {error
                ? "UPDATE FAILED"
                : market
                  ? "ONLINE"
                  : loading
                    ? "CONNECTING"
                    : "UNAVAILABLE"}
            </span>
            <LocalClock />
            <span>LIVE MARKET / DECISION SNAPSHOT</span>
            <a className="guide-button" href="/docs">
              USER GUIDE
            </a>
          </div>
          <p>
            Market data and scenario analysis are informational. No trades are
            placed.
          </p>
          <a
            href="https://www.tradingview.com/"
            target="_blank"
            rel="noreferrer"
          >
            Charts by TradingView Lightweight Charts™
          </a>
        </footer>
      </main>
    </QuoteProvider>
  );
}
