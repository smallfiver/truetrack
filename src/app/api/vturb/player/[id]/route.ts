import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/supabase';
import { d1SafeQuery } from '@/lib/d1';
import { getCampaignsWithMetrics } from '@/lib/google-ads-d1';
import {
  listPlayers, playerStats, playerStatsByDay, retentionCurve, statsByUtm,
  PLAY_RATE_TARGET, PITCH_TARGET,
} from '@/lib/vturb';
import { lerPeriodo } from '@/lib/periodo';

// GET /api/vturb/player/:id?range=7d
// Funil completo de uma VSL + cruzamento com as campanhas do Google Ads
// (utm_campaign = id da campanha) e com as vendas reais do rastreamento.
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const { id } = await params;
  const { startDate, endDate, days } = lerPeriodo(new URL(request.url).searchParams, 7);

  try {
    const player = (await listPlayers()).find((p) => p.id === id);
    if (!player) return NextResponse.json({ error: 'VSL não encontrada na VTurb' }, { status: 404 });

    const [stats, byDay, curve, byCampaign, byContent, campaigns, sales] = await Promise.all([
      playerStats(player, startDate, endDate),
      playerStatsByDay(player, startDate, endDate).catch(() => []),
      retentionCurve(player, startDate, endDate).catch(() => ({ average_watched_time: 0, points: [] })),
      statsByUtm(player, startDate, endDate, 'utm_campaign').catch(() => []),
      statsByUtm(player, startDate, endDate, 'utm_content').catch(() => []),
      getCampaignsWithMetrics(startDate, endDate).catch(() => []),
      d1SafeQuery(
        `SELECT utm_campaign, utm_content, COUNT(*) AS n, SUM(__BRL__) AS revenue
         FROM purchases
         WHERE event_name = 'purchase' AND datetime(created_at, '-3 hours') BETWEEN ? AND ?
         GROUP BY utm_campaign, utm_content`,
        [`${startDate} 00:00:00`, `${endDate} 23:59:59`]
      ),
    ]);

    const salesBy = (field: 'utm_campaign' | 'utm_content') => {
      const m = new Map<string, { sales: number; revenue: number }>();
      for (const r of sales.rows) {
        const k = r[field];
        if (!k) continue;
        const cur = m.get(k) ?? { sales: 0, revenue: 0 };
        cur.sales += Number(r.n) || 0;
        cur.revenue += Number(r.revenue) || 0;
        m.set(k, cur);
      }
      return m;
    };
    const campSales = salesBy('utm_campaign');
    const contentSales = salesBy('utm_content');
    const campById = new Map(campaigns.map((c) => [c.campaignId, c]));

    const campaignsRows = byCampaign
      .map((r) => {
        const c = campById.get(r.value);
        const s = campSales.get(r.value) ?? { sales: 0, revenue: 0 };
        return {
          ...r,
          label: c ? c.name : r.value,
          account: c?.accountLabel ?? null,
          spend: c?.spend ?? null,
          cost_per_play: c && r.plays ? c.spend / r.plays : null,
          sales: s.sales,
          revenue: s.revenue,
          cpa: c && s.sales ? c.spend / s.sales : null,
        };
      })
      .sort((a, b) => b.views - a.views);

    const contentRows = byContent
      .map((r) => ({ ...r, label: r.value, ...(contentSales.get(r.value) ?? { sales: 0, revenue: 0 }) }))
      .sort((a, b) => b.views - a.views)
      .slice(0, 50);

    return NextResponse.json({
      player,
      stats,
      byDay,
      curve,
      campaigns: campaignsRows,
      contents: contentRows,
      targets: { play_rate: PLAY_RATE_TARGET, pitch_rate: PITCH_TARGET },
      period: { startDate, endDate, days },
    });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
