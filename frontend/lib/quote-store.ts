import { numeric, timestamp, ProviderError } from "./market-validation";

export type Quote = { price: number; time: number };
export type QuoteState = { quote: Quote | null; stale: boolean };
const EMPTY_QUOTE: QuoteState = { quote: null, stale: true };

export function parseQuote(price: unknown, time: unknown): Quote {
  const value = numeric(price),
    eventTime = timestamp(time);
  if (value === null || value <= 0 || eventTime > Date.now() + 60000)
    throw new Error("Invalid trade.");
  return { price: value, time: eventTime };
}

export async function fetchLatestQuote(signal: AbortSignal): Promise<Quote> {
  const response = await fetch(
    "https://data-api.binance.vision/api/v3/trades?symbol=BTCUSDT&limit=1",
    {
      cache: "no-store",
      credentials: "omit",
      signal: AbortSignal.any([signal, AbortSignal.timeout(10000)]),
    },
  );
  if (!response.ok)
    throw new ProviderError("Latest trade unavailable.", response.status);
  const data: unknown = await response.json();
  if (!Array.isArray(data) || !data.length)
    throw new Error("Latest trade unavailable.");
  return parseQuote(data[0]?.price, data[0]?.time);
}

// One transport per public workspace. Only quote subscribers receive trade updates.
export function createQuoteStore() {
  let state = EMPTY_QUOTE;
  const listeners = new Set<() => void>();
  let cleanup: (() => void) | undefined;
  const publish = (quote: Quote | null) => {
    const stale = !quote || Date.now() - quote.time > 15000;
    if (
      state.quote?.time === quote?.time &&
      state.quote?.price === quote?.price &&
      state.stale === stale
    )
      return;
    state = { quote, stale };
    listeners.forEach((listener) => listener());
  };
  function stop() {
    cleanup?.();
    cleanup = undefined;
  }
  function start() {
    if (cleanup) return;
    let disposed = false,
      socket: WebSocket | null = null,
      pending = false,
      socketTradeTime = 0;
    let reconnect: ReturnType<typeof setTimeout> | undefined;
    let fallback: AbortController | null = null;
    const controller = new AbortController();
    const visible = () => document.visibilityState !== "hidden";
    const healthy = () =>
      socket?.readyState === 1 &&
      socketTradeTime > 0 &&
      Date.now() - socketTradeTime <= 15000;
    function accept(quote: Quote) {
      if (!disposed && (!state.quote || quote.time >= state.quote.time))
        publish(quote);
    }
    function reconnectLater() {
      clearTimeout(reconnect);
      if (!disposed && visible()) reconnect = setTimeout(connect, 3000);
    }
    function connect() {
      if (disposed || !visible() || (socket && socket.readyState < 2)) return;
      try {
        const current = new WebSocket(
          "wss://data-stream.binance.vision:443/ws/btcusdt@trade",
        );
        socket = current;
        current.onmessage = (event) => {
          if (disposed || socket !== current) return;
          try {
            const data = JSON.parse(event.data);
            if (data.s !== "BTCUSDT") return;
            const quote = parseQuote(data.p, data.T);
            socketTradeTime = Math.max(socketTradeTime, quote.time);
            accept(quote);
            if (healthy()) fallback?.abort();
          } catch {
            /* Ignore malformed provider events. */
          }
        };
        current.onerror = () => current.close();
        current.onclose = () => {
          if (socket === current) {
            socket = null;
            socketTradeTime = 0;
            reconnectLater();
            void poll();
          }
        };
      } catch {
        socket = null;
        reconnectLater();
      }
    }
    async function poll() {
      if (pending || disposed || !visible() || healthy()) return;
      pending = true;
      const request = new AbortController();
      fallback = request;
      try {
        accept(
          await fetchLatestQuote(
            AbortSignal.any([controller.signal, request.signal]),
          ),
        );
      } catch {
        /* Retain the last successful trade and let stale detection describe it. */
      } finally {
        pending = false;
        if (fallback === request) fallback = null;
      }
    }
    function visibility() {
      if (visible()) {
        connect();
        publish(state.quote);
        void poll();
      } else {
        clearTimeout(reconnect);
        fallback?.abort();
        const previous = socket;
        socket = null;
        socketTradeTime = 0;
        previous?.close();
      }
    }
    const timer = setInterval(() => {
      if (visible()) {
        publish(state.quote);
        void poll();
      }
    }, 5000);
    document.addEventListener("visibilitychange", visibility);
    cleanup = () => {
      disposed = true;
      controller.abort();
      fallback?.abort();
      clearTimeout(reconnect);
      clearInterval(timer);
      document.removeEventListener("visibilitychange", visibility);
      const previous = socket;
      socket = null;
      previous?.close();
    };
    connect();
    void poll();
  }
  return {
    start,
    stop,
    getSnapshot: () => state,
    getServerSnapshot: () => EMPTY_QUOTE,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
export type QuoteStore = ReturnType<typeof createQuoteStore>;
