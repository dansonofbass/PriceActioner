"use client";
import { money, number } from "@/lib/api";
import { useLiveQuote } from "@/lib/live-quote";
import MarketHeader from "./MarketHeader";

export function QuoteHeader({ frozen = false }: { frozen?: boolean }) {
  const { quote, stale } = useLiveQuote();
  return (
    <MarketHeader
      status={
        frozen ? "FROZEN SNAPSHOT" : stale ? "QUOTE DELAYED" : "LIVE BINANCE"
      }
      updated={quote?.time}
    />
  );
}

export function MarketPrice({
  previousClose,
  timeframe,
}: {
  previousClose?: number;
  timeframe: string;
}) {
  const { quote } = useLiveQuote();
  const change =
    quote && previousClose ? (quote.price / previousClose - 1) * 100 : null;
  return (
    <div className="market-heading">
      <div>
        <span className="eyebrow">BITCOIN / TETHER</span>
        <div className="market-price">{money(quote?.price)}</div>
      </div>
      <div className="price-change">
        <span>
          {change == null ? "—" : `${change >= 0 ? "+" : ""}${number(change)}%`}
        </span>
        <small>VS PREVIOUS {timeframe.toUpperCase()} CLOSE</small>
      </div>
    </div>
  );
}

export function QuoteNotice() {
  const { quote, stale } = useLiveQuote();
  return stale ? (
    <p className="notice">
      Live quote is unavailable or delayed. Last trade:{" "}
      {quote ? new Date(quote.time).toLocaleString() : "not received"}.
    </p>
  ) : null;
}
