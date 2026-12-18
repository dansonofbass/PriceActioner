import 'server-only';
import type { Result } from '../types';

export function calculateRisk(result: Result) {
  const c = result.context, tf = c.analysis_plan.primary_timeframe;
  const zones = c.support_resistance[tf], price = c.current_price;
  // This application supports spot holdings and exits, never leveraged shorts.
  const invalidation = zones.nearest_support?.low ?? null;
  const target = zones.nearest_resistance?.low ?? null;
  const valid = invalidation !== null && invalidation > 0 && invalidation < price;
  const distance = valid ? (price - invalidation!) / price * 100 : null;
  const reward = target !== null && target > price ? (target - price) / price * 100 : null;
  return {
    basis: 'Unleveraged spot BTC exposure at the latest closed 5m reference price. Selling is an exit, not a short position.',
    reference_price: price, invalidation_level: valid ? invalidation : null,
    downside_to_invalidation_pct: distance, scenario_resistance: reward === null ? null : target,
    upside_to_resistance_pct: reward,
    reward_to_risk: reward !== null && distance !== null ? reward / distance : null,
    atr_percent: c.volatility[tf].atr_percent,
    uncertainty_share: c.deterministic_evidence.uncertain,
    note: 'Distance to structural invalidation is a scenario loss on the BTC position, not a probability of loss or an account-risk percentage. Fees, slippage and gaps are excluded. Actual account risk needs position size and account equity. No stop order is placed.',
  };
}
