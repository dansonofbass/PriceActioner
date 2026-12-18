import type { AnalysisResponse } from "./analysis-snapshot";
import { isTimeframe } from "./public-market";
import { parseTechnical } from "./market-overview";
import type { Intent } from "./types";

function invalid(): never {
  throw new Error(
    "Invalid analysis response. The report could not be verified. Please retry.",
  );
}
function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) invalid();
  return value as Record<string, unknown>;
}
function text(value: unknown): string {
  if (typeof value !== "string" || !value.trim()) invalid();
  return value;
}
function num(value: unknown, min = -Infinity, max = Infinity): number {
  if (
    typeof value !== "number" ||
    !Number.isFinite(value) ||
    value < min ||
    value > max
  )
    invalid();
  return value;
}
function nullable(value: unknown, min = -Infinity, max = Infinity) {
  if (value !== null) num(value, min, max);
}
function strings(value: unknown): string[] {
  if (!Array.isArray(value)) invalid();
  return value.map(text);
}
function flag(value: unknown) {
  if (typeof value !== "boolean") invalid();
}
function epoch(value: unknown) {
  const n = num(value, 0);
  if (!Number.isSafeInteger(n)) invalid();
  return n;
}
function frame(value: unknown) {
  const name = text(value);
  if (!isTimeframe(name)) invalid();
  return name;
}
function zone(value: unknown) {
  if (value === null) return;
  const z = object(value),
    low = num(z.low, Number.MIN_VALUE),
    high = num(z.high, low);
  num(z.midpoint, low, high);
  num(z.strength, 0, 100);
  const touches = num(z.touches, 0);
  if (!Number.isInteger(touches)) invalid();
  flag(z.major);
  if (!["support", "resistance"].includes(text(z.zone_type))) invalid();
  Object.values(object(z.breakdown)).forEach((v) => num(v));
}
function choice(value: unknown, allowed: string[]) {
  const c = object(value);
  if (!allowed.includes(text(c.choice))) invalid();
  nullable(c.confidence, 0, 1);
  const probabilities = object(c.probabilities);
  if (!Object.keys(probabilities).length) invalid();
  Object.entries(probabilities).forEach(([key, v]) => {
    if (!allowed.includes(key)) invalid();
    num(v, 0, 1);
  });
}

// Validate the nested fields consumed by the public report before React sees them.
// The assertion is confined to this checked wire boundary; shared admin contracts stay unchanged.
export function validateAnalysisResponse(
  value: unknown,
  intent: Intent,
): asserts value is AnalysisResponse {
  const data = object(value),
    c = object(data.context),
    plan = object(c.analysis_plan);
  const reference = epoch(data.reference_at),
    completed = epoch(data.completed_at);
  if (
    completed < reference ||
    completed > Date.now() + 60000 ||
    reference < Date.now() - 120000 ||
    Date.parse(text(data.timestamp)) !== reference ||
    c.generated_at !== data.timestamp
  )
    invalid();
  for (const key of [
    "analysis_id",
    "status",
    "engine_version",
    "jev_mode",
    "price_basis",
  ])
    text(data[key]);
  const submitted = object(c.user_intent);
  Object.entries(intent).forEach(([key, v]) => {
    if (submitted[key] !== v) invalid();
  });
  num(c.current_price, Number.MIN_VALUE);
  num(plan.requested_horizon_days, 1);
  const primary = frame(plan.primary_timeframe);
  frame(plan.secondary_timeframe);
  frame(plan.context_timeframe);
  const weights = object(plan.timeframe_weights);
  if (!Object.keys(weights).length) invalid();
  Object.entries(weights).forEach(([key, v]) => {
    frame(key);
    num(v, 0, 1);
  });
  if (
    Math.abs(
      Object.values(weights).reduce<number>((sum, v) => sum + num(v), 0) - 1,
    ) > 1e-8
  )
    invalid();
  strings(data.missing_timeframes).forEach(frame);
  const maps = [
    "market_structures",
    "support_resistance",
    "momentum",
    "volume",
    "volatility",
    "price_action",
  ] as const;
  const structures = object(c.market_structures);
  for (const name of maps) {
    const map = object(c[name]);
    Object.keys(map).forEach(frame);
  }
  if (!structures[primary] || !structures["5m"]) invalid();
  for (const key of Object.keys(structures)) {
    const structure = object(structures[key]);
    if (
      !["bullish", "bearish", "range", "transition"].includes(
        text(structure.state),
      )
    )
      invalid();
    if (!Array.isArray(structure.sequence)) invalid();
    structure.sequence.forEach((item) => {
      const s = object(item);
      if (s.label !== null) text(s.label);
      num(s.price, Number.MIN_VALUE);
    });
    const sr = object(object(c.support_resistance)[key]);
    zone(sr.nearest_support);
    zone(sr.nearest_resistance);
    const m = object(object(c.momentum)[key]);
    num(m.rsi14, 0, 100);
    for (const name of ["ema20", "ema50", "ema200"])
      num(m[name], Number.MIN_VALUE);
    num(m.macd);
    num(m.macd_histogram);
    text(m.ema20_slope);
    const volume = object(object(c.volume)[key]);
    nullable(volume.volume_ratio, 0);
    nullable(volume.taker_buy_ratio, 0, 1);
    text(volume.classification);
    const volatility = object(object(c.volatility)[key]);
    for (const name of [
      "atr14",
      "atr_percent",
      "historical_volatility_annualized_pct",
    ])
      num(volatility[name], 0);
    text(volatility.classification);
    const action = object(object(c.price_action)[key]);
    flag(action.volume_confirmed);
    if (!Array.isArray(action.events)) invalid();
    action.events.forEach((item) => {
      const e = object(item);
      text(e.event);
      num(e.level, Number.MIN_VALUE);
    });
  }
  const ev = object(c.deterministic_evidence);
  for (const name of ["bullish_evidence", "bearish_evidence", "uncertain"])
    num(ev[name], 0, 100);
  Object.entries(object(ev.breakdown)).forEach(([key, v]) => {
    frame(key);
    const e = object(v);
    num(e.weight, 0, 1);
    num(e.signal, -1, 1);
    for (const name of ["bullish", "bearish", "uncertain"])
      num(e[name], 0, 100);
  });
  const alignment = object(data.alignment);
  num(alignment.alignment_score, 0, 100);
  text(alignment.alignment_direction);
  const thesis = object(c.thesis_invalidation);
  text(thesis.current_structure_valid_while);
  strings(thesis.weakening_conditions);
  if (thesis.strong_invalidation !== null) {
    const strong = object(thesis.strong_invalidation);
    text(strong.condition);
    nullable(strong.level, Number.MIN_VALUE);
    text(strong.structure_condition);
  }
  const risk = object(data.risk);
  text(risk.basis);
  text(risk.note);
  num(risk.reference_price, Number.MIN_VALUE);
  num(risk.atr_percent, 0);
  num(risk.uncertainty_share, 0, 100);
  for (const key of [
    "invalidation_level",
    "downside_to_invalidation_pct",
    "scenario_resistance",
    "upside_to_resistance_pct",
    "reward_to_risk",
  ])
    nullable(risk[key], 0);
  if (!strings(data.scenarios).length) invalid();
  try {
    const a = object(data.assessment);
    if (!["complete", "not_configured", "unavailable"].includes(text(a.status)))
      invalid();
    text(a.message);
    if (a.requires_review !== undefined) flag(a.requires_review);
    if (a.model !== undefined) text(a.model);
    if (a.status === "complete") {
      choice(a.recommendation, [
        "proceed",
        "wait",
        "avoid",
        "insufficient_data",
      ]);
      choice(a.risk, ["low", "moderate", "high", "unknown"]);
    } else if (a.recommendation !== undefined || a.risk !== undefined)
      invalid();
  } catch {
    data.assessment = {
      status: "unavailable",
      message:
        "Jev assessment is unavailable or invalid. Technical calculations remain available; no AI recommendation was generated.",
    };
  }
  try {
    if (data.technical !== null) {
      const technical = parseTechnical(data.technical);
      if (technical.time !== reference) invalid();
      const frames = new Set(technical.frames.map((f) => f.timeframe));
      if (
        ["1h", "4h", "1d"].some(
          (f) => technical.missing.includes(f) === frames.has(f),
        ) ||
        technical.missing.some((f) => !["1h", "4h", "1d"].includes(f))
      )
        invalid();
      for (const f of technical.frames) {
        const m = object(object(c.momentum)[f.timeframe]);
        if (
          f.rsi !== m.rsi14 ||
          f.state !== object(structures[f.timeframe]).state
        )
          invalid();
      }
      data.technical = technical;
    }
  } catch {
    data.technical = null;
    data.technical_error =
      "Independent market direction is unavailable: invalid technical snapshot data.";
  }
  if (typeof data.technical_error !== "string") delete data.technical_error;
}
