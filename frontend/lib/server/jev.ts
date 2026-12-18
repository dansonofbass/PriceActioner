import 'server-only';
import type { Result } from '../types';
import type { calculateRisk } from './risk';

const criteria = {
  proceed: 'The supplied calculations support the requested spot action now within the stated risk preference.',
  wait: 'Wait for closed-candle confirmation or a better entry/exit; evidence is mixed or risk is unfavorable.',
  avoid: 'The supplied evidence materially contradicts the requested action or its risk preference.',
  insufficient_data: 'Missing evidence prevents a defensible assessment.',
};
const riskCriteria = {
  low: 'Comparatively limited technical risk: established nearby invalidation, favorable reward-to-risk and aligned evidence.',
  moderate: 'Meaningful downside or mixed evidence; confirmation and invalidation require monitoring.',
  high: 'Adverse alignment, elevated volatility, poor reward-to-risk or substantial uncertainty.',
  unknown: 'Insufficient data or no established invalidation; risk cannot be assessed.',
};
export function parseChoice(value: unknown, options: Record<string, string>) {
  if (!value || typeof value !== 'object') throw new Error('Invalid Jev response.');
  const x = value as Record<string, unknown>;
  if (x.type !== 'choice' || typeof x.choice !== 'string' || !(x.choice in options)
    || !(x.confidence === null || typeof x.confidence === 'number' && Number.isFinite(x.confidence) && x.confidence >= 0 && x.confidence <= 1)
    || !x.probabilities || typeof x.probabilities !== 'object') throw new Error('Invalid Jev response.');
  const probabilities = x.probabilities as Record<string, number>;
  if (Object.keys(probabilities).length !== Object.keys(options).length || Object.keys(options).some(k =>
    typeof probabilities[k] !== 'number' || !Number.isFinite(probabilities[k]) || probabilities[k] < 0 || probabilities[k] > 1)
    || Math.abs(Object.values(probabilities).reduce((a,b)=>a+b,0)-1) > .02) throw new Error('Invalid Jev probabilities.');
  return { choice: x.choice, confidence: x.confidence as number | null, probabilities };
}

export async function assessWithJev(result: Result, risk: ReturnType<typeof calculateRisk>, signal: AbortSignal) {
  const key = process.env.TYPESAFE_API_KEY;
  if (!key) return { status: 'not_configured' as const, message: 'Jev is not configured. Technical calculations are available; no AI recommendation was generated.' };
  try {
    const response = await fetch('https://api.typesafe.ai/v1/systemone', {
      method: 'POST', cache: 'no-store', signal: AbortSignal.any([signal, AbortSignal.timeout(20000)]),
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: process.env.JEV_MODEL || 'jev-latest', state: { context: result.context, risk, missing_timeframes: result.missing_timeframes,
        constraints: 'Spot BTC only. No leverage or short selling. Selling exits holdings. Waiting has opportunity cost. Calculated evidence shares are not outcome probabilities. Evaluate supplied data only; do not predict returns.' },
        questions: {
          recommendation: { type: 'choice', instructions: 'Does the supplied technical evidence support the requested action at this horizon and risk preference?', criteria },
          risk: { type: 'choice', instructions: 'Classify technical risk of the proposed action. For hold/buy assess retained/acquired exposure; for sell assess exit timing and foregone upside; for wait assess premature entry versus opportunity cost. Missing invalidation cannot support low risk.', criteria: riskCriteria },
        } }),
    });
    if (!response.ok) throw new Error('Provider unavailable.');
    const body = await response.json();
    const recommendation = parseChoice(body.answers?.recommendation, criteria);
    const riskAnswer = parseChoice(body.answers?.risk, riskCriteria);
    const review = recommendation.confidence === null || recommendation.confidence < .6 || riskAnswer.confidence === null || riskAnswer.confidence < .6 || result.missing_timeframes.length > 0 || risk.invalidation_level === null;
    return { status: 'complete' as const, model: typeof body.model === 'string' ? body.model : process.env.JEV_MODEL || 'jev-latest',
      recommendation, risk: riskAnswer, requires_review: review,
      message: review ? 'Wait for confirmation: missing evidence or low model confidence requires review.' : criteria[recommendation.choice as keyof typeof criteria] };
  } catch {
    return { status: 'unavailable' as const, message: 'Jev could not return a validated assessment. Technical calculations remain available; no AI recommendation was generated.' };
  }
}
