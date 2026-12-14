import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/supabase';
import { getCampaignSettings } from '@/lib/google-ads-d1';
import { attributeRevenue, getMetaAdObjectsWithMetrics, getMetaCampaignsWithMetrics, getPurchasesByUtm, getPurchasesByUtmCampaign } from '@/lib/meta-ads-d1';
import { subDays, format, parseISO } from 'date-fns';
import { lerPeriodo } from '@/lib/periodo';

// Campanhas ao vivo do Meta (todas as contas habilitadas) + vendas do D1.
// Receita = vendas aprovadas do tracking (purchases) cujo utm_campaign é o ID
// da campanha, "nome|id", ou o nome da campanha (ver attributeRevenue).
// id da linha = "<act_...>:<campaignId>" (mesma chave de upfiy_campaign_settings).
export async function GET(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const { searchParams } = new URL(request.url);
  const range = searchParams.get('range');
  const productId = searchParams.get('product_id') || null;

  const { startDate, endDate, days } = lerPeriodo(searchParams, 30);

  try {
    // ?level=adset|ad → conjuntos/anúncios (somente leitura). Sem level: campanhas, como sempre.
    const level = searchParams.get('level');
    if (level === 'adset' || level === 'ad') {
      const [{ objects, errors }, settings, purchases] = await Promise.all([
        getMetaAdObjectsWithMetrics(level, startDate, endDate),
        getCampaignSettings(),
        getPurchasesByUtm(level === 'adset' ? 'utm_medium' : 'utm_content', startDate, endDate),
      ]);
      const rev = attributeRevenue(objects.map((o) => ({ campaignId: o.id, name: o.name })), purchases);
      const rows = objects
        .map((o) => {
          const r = rev.get(o.id) || { n: 0, revenue: 0 };
          return {
            id: `${o.accountId}:${o.id}`,
            account_id: o.accountId,
            account_name: o.accountName,
            currency: o.currency,
            campaign_id: o.campaignId,
            adset_id: o.adsetId,
            name: o.name,
            status: o.status === 'ACTIVE' ? 'ENABLED' : 'PAUSED',
            effective_status: o.effectiveStatus,
            budget: o.dailyBudget,
            lifetime_budget: o.lifetimeBudget,
            // produto vem da campanha pai (a marcação é por campanha)
            product_id: settings.get(`${o.accountId}:${o.campaignId}`)?.product_name ?? null,
            spend: o.spend,
            revenue: r.revenue,
            sales: r.n,
            clicks: o.clicks,
            impressions: o.impressions,
            conversions: o.metaPurchases,
          };
        })
        .filter((o) => !productId || o.product_id === productId)
        .sort((a, b) => b.spend - a.spend);
      return NextResponse.json({ campaigns: rows, errors, period: { startDate, endDate, days } });
    }

    const [{ campaigns, errors }, settings, purchases] = await Promise.all([
      getMetaCampaignsWithMetrics(startDate, endDate),
      getCampaignSettings(),
      getPurchasesByUtmCampaign(startDate, endDate),
    ]);

    const rev = attributeRevenue(campaigns, purchases);

    const result = campaigns
      .map((c) => {
        const key = `${c.accountId}:${c.campaignId}`;
        const s = settings.get(key);
        const r = rev.get(c.campaignId) || { n: 0, revenue: 0 };
        const spend = c.spend;
        return {
          id: key,
          account_id: c.accountId,
          account_name: c.accountName,
          currency: c.currency,
          campaign_id: c.campaignId,
          name: c.name,
          status: c.status === 'ACTIVE' ? 'ENABLED' : 'PAUSED',
          effective_status: c.effectiveStatus,
          objective: c.objective,
          budget: c.budgetLevel === 'campaign_lifetime' ? 0 : c.dailyBudget,
          budget_level: c.budgetLevel, // campaign_daily (CBO) | campaign_lifetime | adset (ABO: soma dos conjuntos ativos)
          lifetime_budget: c.lifetimeBudget,
          cpa_target: s?.cpa_target ?? null,
          product_id: s?.product_name ?? null,
          spend,
          revenue: r.revenue,
          sales: r.n,
          profit: r.revenue - spend,
          roas: spend > 0 ? r.revenue / spend : 0,
          roi: spend > 0 ? ((r.revenue - spend) / spend) * 100 : 0,
          cpa: r.n > 0 ? spend / r.n : 0,
          clicks: c.clicks,
          impressions: c.impressions,
          conversions: c.metaPurchases, // compras segundo o pixel/CAPI do Meta
          meta_purchase_value: c.metaPurchaseValue,
          ctr: c.impressions > 0 ? (c.clicks / c.impressions) * 100 : 0,
          cpc: c.clicks > 0 ? spend / c.clicks : 0,
        };
      })
      .filter((c) => !productId || c.product_id === productId)
      .sort((a, b) => b.spend - a.spend);

    return NextResponse.json({ campaigns: result, errors, period: { startDate, endDate, days } });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
