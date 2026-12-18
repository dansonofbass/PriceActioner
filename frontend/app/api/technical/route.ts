import { NextResponse } from 'next/server';
import { fetchTechnical } from '@/lib/server/technical';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 30;
export async function GET(request: Request) {
  const headers = { 'Cache-Control': 'no-store, private' };
  try { return NextResponse.json(await fetchTechnical(request.signal), { headers }); }
  catch { return NextResponse.json({ detail: 'Fresh market direction unavailable.' }, { status: 502, headers }); }
}
