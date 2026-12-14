import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/supabase';
import { d1Query } from '@/lib/d1';
import { acharProduto, lerProduto, contasDoProduto, filtroContasSQL } from '@/lib/produtos';
import { chaveConfig, normalizarConfig } from '@/lib/produto-config';

// Inteligência de Canais: histórico (upfiy_channels, mantido pelo monitor) agregado
// por canal, com classificação Vencedor / Observação / Possível exclusão e o "Total: outros".
// Conversões = as que a própria conta do Google Ads registra (UTMify/tag): o nosso
// rastreamento não recebe o canal (o {placement} vem vazio em Demand Gen).
// Por produto (?product_id=): só as contas ligadas a ele (etiqueta ou campanha) — o
// histórico de canais e os totais são por conta, então esse é o recorte consistente.
type Rules = { min_spend: number; max_cpa: number };
const DEFAULT_RULES: Rules = { min_spend: 15, max_cpa: 80 };

async function getRules(): Promise<Rules> {
  const row = await d1Query("SELECT value FROM kv_config WHERE key = 'CHANNEL_RULES'");
  try {
    return { ...DEFAULT_RULES, ...JSON.parse(row[0]?.value || '{}') };
  } catch {
    return DEFAULT_RULES;
  }
}

function monthFrom(n: number) {
  const d = new Date(Date.now() - 3 * 3600_000);
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() - (n - 1));
  return d.toISOString().slice(0, 7);
}

export async function GET(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const sp = new URL(request.url).searchParams;
  const months = Math.min(12, Math.max(1, Number(sp.get('months') || 3)));
  const account = (sp.get('account') || '').replace(/\D/g, '');
  const since = monthFrom(months);
  const produto = await acharProduto(lerProduto(sp));
  if (lerProduto(sp) && !produto) return NextResponse.json({ error: 'Produto não encontrado.' }, { status: 404 });
  const contas = produto ? await contasDoProduto(produto.name) : null;
  // Uma conta escolhida só vale se for do produto (quando há produto).
  const contaValida = account && (!contas || contas.has(account)) ? account : '';
  const fConta = contaValida ? { sql: ' AND customer_id = ?', params: [contaValida] } : filtroContasSQL(contas);
  const accSql = fConta.sql;
  const params = [since, ...fConta.params];
  const fLista = filtroContasSQL(contas, 't.customer_id');

  const [rules, rows, totals, accounts, excluded, dead, cfgRow] = await Promise.all([
    getRules(),
    d1Query(
      `SELECT placement, MAX(type) AS type, MAX(name) AS name, MAX(url) AS url,
              SUM(cost) AS cost, SUM(clicks) AS clicks, SUM(impressions) AS impressions,
              SUM(conversions) AS conversions, SUM(conv_value) AS conv_value,
              COUNT(DISTINCT campaign_id) AS campaigns, COUNT(DISTINCT customer_id) AS n_accounts,
              COUNT(DISTINCT CASE WHEN conversions > 0 THEN campaign_id END) AS campaigns_conv,
              GROUP_CONCAT(DISTINCT customer_id) AS cids
       FROM upfiy_channels WHERE month >= ?${accSql}
       GROUP BY placement ORDER BY SUM(conversions) DESC, SUM(cost) DESC LIMIT 2000`,
      params
    ),
    d1Query(
      `SELECT SUM(total_cost) AS total_cost, SUM(total_conv) AS total_conv, SUM(placed_cost) AS placed_cost,
              SUM(placed_conv) AS placed_conv, SUM(channels) AS channels, MAX(truncated) AS truncated, MIN(month) AS first_month
       FROM upfiy_channel_totals WHERE month >= ?${accSql}`,
      params
    ),
    d1Query(
      `SELECT DISTINCT t.customer_id, g.label FROM upfiy_channel_totals t
       LEFT JOIN google_ads_accounts g ON g.customer_id = t.customer_id WHERE t.total_cost > 0${fLista.sql}`,
      fLista.params
    ),
    d1Query('SELECT customer_id, placement FROM upfiy_exclusions'),
    d1Query("SELECT customer_id FROM ads_account_status WHERE account_status IN ('SUSPENDED','CANCELED','CLOSED')"),
    produto ? d1Query('SELECT value FROM kv_config WHERE key = ?', [chaveConfig(produto.name)]) : Promise.resolve([]),
  ]);
  // Meta de entrega (regra 60/40) do produto; sem produto vale o padrão.
  let metaPct = normalizarConfig(null).canais.meta_pct;
  try { if (cfgRow[0]?.value) metaPct = normalizarConfig(JSON.parse(String(cfgRow[0].value))).canais.meta_pct; } catch { /* config ilegível: padrão */ }

  const label = new Map(accounts.map((a) => [a.customer_id, a.label || a.customer_id]));
  const ex = new Set(excluded.map((e) => `${e.customer_id}|${e.placement}`));
  const deadSet = new Set(dead.map((d) => d.customer_id));

  const channels = rows.map((r) => {
    const cost = Number(r.cost), conv = Number(r.conversions), clicks = Number(r.clicks), impr = Number(r.impressions);
    const cpa = conv > 0 ? cost / conv : null;
    const cids = String(r.cids || '').split(',').filter(Boolean);
    const excludable = !(r.type === 'WEBSITE' && /(^|\.)(youtube\.com|google\.com)$/.test(String(r.placement)));
    let cls: 'vencedor' | 'observacao' | 'excluir' = 'observacao';
    let why = 'poucos dados ainda';
    if (conv >= 1 && cpa! <= rules.max_cpa) {
      cls = 'vencedor';
      why = `${conv.toFixed(0)} venda(s) com CPA dentro do limite`;
    } else if (conv >= 1) {
      cls = excludable ? 'excluir' : 'observacao';
      why = `CPA acima do limite (R$ ${rules.max_cpa})`;
    } else if (cost >= rules.min_spend) {
      cls = excludable ? 'excluir' : 'observacao';
      why = `gastou acima de R$ ${rules.min_spend} sem vender`;
    }
    const liveCids = cids.filter((c) => !deadSet.has(c));
    return {
      placement: r.placement, type: r.type, name: r.name || r.placement, url: r.url,
      cost, clicks, impressions: impr, conversions: conv, conv_value: Number(r.conv_value), cpa,
      conv_rate: clicks ? (conv / clicks) * 100 : 0,
      campaigns: Number(r.campaigns), campaigns_conv: Number(r.campaigns_conv), n_accounts: Number(r.n_accounts),
      accounts: cids.map((c) => ({ customer_id: c, label: label.get(c) || c })),
      class: cls, why,
      strong: cls === 'vencedor' && (conv >= 2 || Number(r.campaigns_conv) >= 2),
      recurring_bad: cls === 'excluir' && Number(r.campaigns) >= 2,
      excluded_everywhere: liveCids.length > 0 && liveCids.every((c) => ex.has(`${c}|${r.placement}`)),
      exclude_in: liveCids.filter((c) => !ex.has(`${c}|${r.placement}`)),
    };
  });

  const t = totals[0] || {};
  const totalCost = Number(t.total_cost || 0), placedCost = Number(t.placed_cost || 0);
  const totalConv = Number(t.total_conv || 0), placedConv = Number(t.placed_conv || 0);
  const sum = (f: (c: (typeof channels)[number]) => boolean, k: 'cost' | 'conversions') => channels.filter(f).reduce((a, c) => a + c[k], 0);

  return NextResponse.json({
    rules, months, since,
    produto: produto ? { name: produto.name, contas: contas!.size } : null,
    accounts: accounts.map((a) => ({ customer_id: a.customer_id, label: a.label || a.customer_id })),
    channels,
    others: {
      cost: Math.max(0, totalCost - placedCost), conversions: Math.max(0, totalConv - placedConv),
      share: totalCost ? ((totalCost - placedCost) / totalCost) * 100 : 0, truncated: !!Number(t.truncated || 0),
    },
    // Entrega: quanto do gasto caiu em canais (placement identificado) vs "outros". Meta = regra 60/40.
    entrega: {
      canais_cost: Math.min(placedCost, totalCost), outros_cost: Math.max(0, totalCost - placedCost),
      pct: totalCost ? Math.min(100, (placedCost / totalCost) * 100) : null,
      meta_pct: metaPct,
      ok: totalCost ? (placedCost / totalCost) * 100 >= metaPct : null,
    },
    totals: {
      cost: totalCost, conversions: totalConv, channels_seen: Number(t.channels || 0), first_month: t.first_month || null,
      winners: channels.filter((c) => c.class === 'vencedor').length,
      winners_cost: sum((c) => c.class === 'vencedor', 'cost'), winners_conv: sum((c) => c.class === 'vencedor', 'conversions'),
      to_exclude: channels.filter((c) => c.class === 'excluir' && !c.excluded_everywhere).length,
      to_exclude_cost: sum((c) => c.class === 'excluir' && !c.excluded_everywhere, 'cost'),
    },
  });
}

// POST { min_spend, max_cpa } — limites da classificação.
export async function POST(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const b = await request.json().catch(() => ({}));
  const rules: Rules = {
    min_spend: Math.max(1, Number(b.min_spend) || DEFAULT_RULES.min_spend),
    max_cpa: Math.max(1, Number(b.max_cpa) || DEFAULT_RULES.max_cpa),
  };
  await d1Query("INSERT OR REPLACE INTO kv_config (key, value, updated_at) VALUES ('CHANNEL_RULES', ?, CURRENT_TIMESTAMP)", [JSON.stringify(rules)]);
  return NextResponse.json({ ok: true, rules });
}
