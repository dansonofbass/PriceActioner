import { NextResponse } from 'next/server';
import { analyzeMarket } from '@/lib/server/analysis';
import { calculateRisk } from '@/lib/server/risk';
import { assessWithJev } from '@/lib/server/jev';
import type { Intent } from '@/lib/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;
const headers = { 'Cache-Control': 'no-store, private' };
function validIntent(x: unknown): x is Intent {
  if (!x || typeof x !== 'object') return false;
  const v = x as Intent;
  return ['buy','sell','hold','wait'].includes(v.action)
    && [0,1,3,7,14,30].includes(v.action_timing_days)
    && (v.action === 'sell' ? v.holding_period_days === null : [1,3,7,14,30].includes(v.holding_period_days!))
    && ['conservative','balanced','aggressive'].includes(v.risk_profile)
    && ['avoid_bad_entry','catch_trend_early','balanced'].includes(v.priority)
    && typeof v.owns_btc === 'boolean' && (v.action !== 'hold' || v.owns_btc)
    && (v.entry_price === null || v.owns_btc && typeof v.entry_price === 'number' && Number.isFinite(v.entry_price) && v.entry_price > 0);
}
export async function POST(request: Request) {
  const origin = request.headers.get('origin');
  const url=new URL(request.url);
  // Next may normalize request.url to localhost while the actual request Host is 127.0.0.1.
  const requestOrigin=`${url.protocol}//${request.headers.get('host')??url.host}`;
  if (origin && origin !== requestOrigin) return NextResponse.json({ detail: 'Invalid request origin.' }, { status: 403, headers });
  if (!request.headers.get('content-type')?.startsWith('application/json')) return NextResponse.json({ detail: 'JSON required.' }, { status: 415, headers });
  // Bound actual streamed bytes, including requests without Content-Length.
  const reader = request.body?.getReader();
  if (!reader) return NextResponse.json({ detail: 'Missing input.' }, { status: 400, headers });
  let size = 0, text = '';
  const decoder = new TextDecoder();
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 4096) { await reader.cancel(); return NextResponse.json({ detail: 'Input too large.' }, { status: 413, headers }); }
      text += decoder.decode(value, { stream: true });
    }
    text += decoder.decode();
    const input: unknown = JSON.parse(text);
    if (!validIntent(input)) return NextResponse.json({ detail: 'Invalid plan. Check the form fields.' }, { status: 400, headers });
    const intent: Intent = { action: input.action, action_timing_days: input.action_timing_days, holding_period_days: input.holding_period_days, risk_profile: input.risk_profile, priority: input.priority, owns_btc: input.owns_btc, entry_price: input.entry_price };
    const result = await analyzeMarket(intent, request.signal);
    const risk = calculateRisk(result);
    const c = result.context, tf = c.analysis_plan.primary_timeframe, zones = c.support_resistance[tf];
    const scenarios = [
      zones.nearest_resistance ? `Upside confirmation: a ${tf} close above ${zones.nearest_resistance.high.toFixed(2)} USDT followed by a successful retest and expanding volume would strengthen upside evidence.` : 'Upside confirmation is unavailable: no confirmed resistance.',
      zones.nearest_support ? `Downside confirmation: a ${tf} close below ${zones.nearest_support.low.toFixed(2)} USDT would weaken support and the spot holding thesis.` : 'Downside invalidation is unavailable: no confirmed support.',
      `Primary structure: ${c.market_structures[tf].state}. Directional alignment: ${result.alignment.alignment_direction}. Missing data: ${result.missing_timeframes.join(', ') || 'none'}.`,
    ];
    const assessment = await assessWithJev(result, risk, request.signal);
    return NextResponse.json({ ...result, scenarios, risk, assessment, completed_at:Date.now(), jev_mode: assessment.status === 'complete' ? 'live' : assessment.status }, { headers });
  } catch (error) {
    const cancelled=request.signal.aborted;
    const detail=cancelled?'Analysis cancelled.':error instanceof SyntaxError?'Invalid JSON.':error instanceof Error?error.message:'Fresh market analysis is unavailable. Please retry.';
    return NextResponse.json({ detail }, { status: cancelled?499:error instanceof SyntaxError?400:502, headers });
  }
}
