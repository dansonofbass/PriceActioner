import 'server-only';
import { fetchPublicMarket } from '../public-market';
import { measure } from './analysis';
import type { Technical } from '../market-overview';
export async function fetchTechnical(signal?: AbortSignal): Promise<Technical> {
 const frames = ['1h','4h','1d'], weights = [.2,.5,.3], time = Date.now();
 const responses = await Promise.allSettled(frames.map(async timeframe => { const market = await fetchPublicMarket(timeframe,signal); return measure(market.candles,time); }));
 const available: Technical['frames'] = [], missing: string[] = []; let signed = 0;
 responses.forEach((r,i) => { if (r.status === 'fulfilled') { signed += r.value.signal*weights[i]; available.push({timeframe:frames[i],state:r.value.state,rsi:r.value.momentum.rsi14,signal:r.value.signal}); } else missing.push(frames[i]); });
 if (!available.length) throw new Error('Market direction needs fresh Binance candles.');
 return { score:50+signed*50,time,missing,frames:available };
}
