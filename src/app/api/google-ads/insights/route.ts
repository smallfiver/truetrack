import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/supabase';
import { getDeliveryInsights } from '@/lib/google-ads-insights';
import { subDays, format, parseISO } from 'date-fns';
import { lerPeriodo } from '@/lib/periodo';

const insightsCache = new Map<string, { at: number; data: any }>();

// GET /api/google-ads/insights?range=7d|14d|30d|90d|today|yesterday
export async function GET(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const { startDate, endDate, days } = lerPeriodo(new URL(request.url).searchParams, 7);

  try {
    // 30 min de cache: cada consulta custa ~9 chamadas por conta na cota diária do Google.
    const key = `${startDate}:${endDate}`;
    const hit = insightsCache.get(key);
    if (hit && Date.now() - hit.at < 30 * 60_000) return NextResponse.json(hit.data);
    const data = { ...(await getDeliveryInsights(startDate, endDate)), period: { startDate, endDate, days } };
    insightsCache.set(key, { at: Date.now(), data });
    return NextResponse.json(data);
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
