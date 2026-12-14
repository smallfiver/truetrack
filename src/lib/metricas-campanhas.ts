import { subDays, format, parseISO } from 'date-fns';
import { d1Query } from '@/lib/d1';
import { cacheGet, cacheOuBusca } from '@/lib/cache';
import { CONTAS_HISTORICO_SQL as CONTAS_LIGADAS, criarResolvedorDeProduto, listContasComHistorico } from '@/lib/google-ads-d1';
import { lerPeriodo, type PeriodoApi } from '@/lib/periodo';
import { lerProduto, listarProdutos } from '@/lib/produtos';
import { carregarVendas, porCampanha, porCampanhaDia } from '@/lib/vendas-unificadas';
import { hierarquiaDeContas, papelDaConta } from '@/lib/hierarquia-contas';

// MÉTRICAS POR CAMPANHA — Google Ads (cópia local que o vigia atualiza de hora em hora; abrir
// a tela não gasta a cota do Google) cruzado com as vendas REAIS da plataforma. Usado pela
// tela de Campanhas Inteligentes (/api/dashboard/campaigns) e pelo ranking "quem está sugando
// o ROI" (/api/dashboard/sugadores) — uma conta só, pras duas telas nunca discordarem.
//
//   venda   = 1 cliente = 1 venda: o produto principal + tudo que ele comprou junto (bump, upsell,
//             downsell) é UMA venda, ligada à campanha do produto principal (lib/vendas-unificadas).
//   receita = a soma de tudo daquela venda: principal + bump + upsell + downsell.
//   CPA     = gasto ÷ vendas.   lucro = receita − gasto (antes de taxa e imposto).
//   veredito: o que fazer com a campanha, numa palavra. A IA/painel só SUGERE.
function formatCustomerId(id: string) {
  return id.length === 10 ? `${id.slice(0, 3)}-${id.slice(3, 6)}-${id.slice(6)}` : id;
}

const MORTA = new Set(['SUSPENDED', 'CANCELED', 'CLOSED']);
export type Veredito = 'escalar' | 'manter' | 'cortar' | 'atencao' | 'conferir' | 'sem_dados' | 'conta_caiu' | 'pausada';

// A conta fica guardada por 45 s e é DIVIDIDA entre as telas que a usam (Campanhas, sugadores, realocar, gestores e a
// atualização automática): antes cada uma refazia as mesmas ~13 consultas no D1, e cada ida ao D1 custa ~0,2 s de rede.
// Quando o próprio painel grava algo que muda a conta (meta de CPA, produto da campanha, pausar…), lib/d1.ts esquece o cache.
const TTL_CONTA_MS = 45_000;
// CONTAS_LIGADAS = todas as contas cadastradas (as mesmas de listContasComHistorico()), direto no SQL: as leituras por conta não esperam
// a lista chegar. Conta que perdeu o login ou foi desativada ENTRA: as campanhas e o gasto dela continuam aparecendo, marcadas, sem ação.

// `funil`: também traz visitas na página e checkouts por campanha (só a tela de Campanhas usa; sugadores, gestores e realocar não precisam).
export async function metricasCampanhas(searchParams: URLSearchParams, diasPadrao = 30, opcoes: { funil?: boolean } = {}) {
  const productId = lerProduto(searchParams);
  const periodo = lerPeriodo(searchParams, diasPadrao);
  const chave = (funil: boolean) => `metricas-campanhas:${funil ? 'funil' : 'base'}:${periodo.startDate}:${periodo.endDate}:${productId ?? ''}`;
  // Quem não pede o funil aproveita a conta COM funil se ela já estiver guardada (os números são os mesmos; só vêm campos a mais, que essas telas não leem).
  const pronta = opcoes.funil ? null : cacheGet<Awaited<ReturnType<typeof calcular>>>(chave(true), TTL_CONTA_MS);
  const r = pronta ?? (await cacheOuBusca(chave(!!opcoes.funil), TTL_CONTA_MS, () => calcular(productId, periodo, !!opcoes.funil)));
  return { ...r, campaigns: [...r.campaigns] }; // lista nova a cada chamada: ordenar/filtrar numa tela não mexe na cópia guardada
}

async function calcular(productId: string | null, periodo: PeriodoApi, comFunil: boolean) {
  const opcoes = { funil: comFunil };
  const { startDate, endDate, days, desdeUtc, ateUtc } = periodo;
  const antFim = format(subDays(parseISO(startDate), 1), 'yyyy-MM-dd');
  const antIni = format(subDays(parseISO(startDate), days), 'yyyy-MM-dd');
  const d7 = format(subDays(parseISO(endDate), 6), 'yyyy-MM-dd');
  const period = { startDate, endDate, days, anterior: { startDate: antIni, endDate: antFim } };

  // Tudo aqui é independente, então sai JUNTO: eram ~6 etapas em fila (contas → funil → vendas → campanhas conhecidas →
  // vendas anteriores → lote final), cada uma esperando a ida e volta da anterior.
  const contasP = listContasComHistorico();
  const [accounts, funilRows, vendasPeriodo, conhecidasRows, vendasAnterior, metas, diario, anterior, { produtoDe, settings }, statusContas, riskRow, produtos] = await Promise.all([
    contasP,
    // Visitas (landing) e checkouts (initiate_checkout) por campanha. INDEXED BY idx_events_created é essencial: sem ele o D1 varre
    // a tabela inteira (26 s); com ele, uma semana são ~8 mil linhas (~150 ms).
    opcoes.funil
      ? d1Query(
          `SELECT utm_campaign, event_name, COUNT(*) AS n FROM events INDEXED BY idx_events_created
           WHERE created_at BETWEEN ? AND ? AND event_name IN ('landing', 'initiate_checkout') AND COALESCE(utm_campaign, '') != ''
           GROUP BY utm_campaign, event_name`, [desdeUtc, ateUtc]).catch(() => [] as any[])
      : Promise.resolve([] as any[]),
    carregarVendas(desdeUtc, ateUtc, { produto: productId }),
    opcoes.funil ? d1Query('SELECT campaign_id FROM upfiy_campaign_meta').catch(() => [] as any[]) : Promise.resolve([] as any[]),
    carregarVendas(`${antIni} 03:00:00`, `${startDate} 02:59:59`, { produto: productId }),
    d1Query(
      `SELECT customer_id, account_label, campaign_id, name, status, channel_type, budget, bidding, primary_status, budget_shared
       FROM upfiy_campaign_meta WHERE status != 'REMOVED' AND customer_id IN (${CONTAS_LIGADAS}) ORDER BY customer_id, campaign_id`
    ),
    d1Query(
      `SELECT customer_id, campaign_id, date, cost, clicks, impressions, conversions, views FROM upfiy_campaign_daily
       WHERE date BETWEEN ? AND ? AND customer_id IN (${CONTAS_LIGADAS}) ORDER BY customer_id, campaign_id, date`, [startDate, endDate]
    ),
    d1Query(
      `SELECT customer_id, campaign_id, SUM(cost) AS cost, SUM(clicks) AS clicks, SUM(impressions) AS impressions, SUM(views) AS views
       FROM upfiy_campaign_daily WHERE date BETWEEN ? AND ? AND customer_id IN (${CONTAS_LIGADAS}) GROUP BY customer_id, campaign_id`, [antIni, antFim]
    ),
    contasP.then((contas) => criarResolvedorDeProduto(contas)), // reaproveita as contas já lidas (antes lia a mesma tabela 2 vezes)
    d1Query('SELECT customer_id, account_status FROM ads_account_status'),
    d1Query("SELECT value FROM kv_config WHERE key = 'RISK_SCORES'"),
    listarProdutos(true),
  ]);
  const ids = accounts.map((a: any) => String(a.customerId));
  if (!ids.length) return { campaigns: [] as any[], period, cobertura: { vendasTotais: 0, vendasComCampanha: 0 } };
  const labels = new Map(accounts.map((a: any) => [String(a.customerId), String(a.label)]));
  const semLogin = new Set(accounts.filter((a) => !a.conectada).map((a) => String(a.customerId)));
  // Conta principal da subconta, só para o nome na tela (não entra em conta nenhuma). Sai das contas já lidas.
  const hierarquia = hierarquiaDeContas(accounts.map((a) => ({ customer_id: a.customerId, label: a.label, login_customer_id: a.loginCustomerId, google_email: a.googleEmail })));
  // Cobertura: das vendas do período, quantas vieram de campanha que o painel conhece (o selo "todas as vendas trackeadas").
  const conhecidas = new Set(conhecidasRows.map((r) => String(r.campaign_id)));
  const cobRows = opcoes.funil
    ? [{ total: vendasPeriodo.length, com_campanha: vendasPeriodo.filter((v) => v.campanha && conhecidas.has(v.campanha)).length }]
    : [];
  const sales = porCampanhaDia(vendasPeriodo);
  const salesAnt = porCampanha(vendasAnterior);

  const statusConta = new Map(statusContas.map((s) => [String(s.customer_id), String(s.account_status || '')]));
  let risco: Record<string, { score: number; level: string; reasons: string[] }> = {};
  try { risco = JSON.parse(riskRow[0]?.value || '{}').accounts || {}; } catch { risco = {}; }
  const metaProduto = new Map(produtos.map((p) => [p.name, p.cpaTarget]));

  const gasto = new Map<string, { spend: number; clicks: number; impressions: number; conversions: number; views: number; dia: Map<string, number> }>();
  for (const r of diario) {
    const k = `${r.customer_id}:${r.campaign_id}`;
    const cur = gasto.get(k) || { spend: 0, clicks: 0, impressions: 0, conversions: 0, views: 0, dia: new Map() };
    cur.spend += Number(r.cost) || 0; cur.clicks += Number(r.clicks) || 0;
    cur.impressions += Number(r.impressions) || 0; cur.conversions += Number(r.conversions) || 0; cur.views += Number(r.views) || 0;
    cur.dia.set(String(r.date), (cur.dia.get(String(r.date)) || 0) + (Number(r.cost) || 0));
    gasto.set(k, cur);
  }
  const gastoAnt = new Map(anterior.map((r) => [`${r.customer_id}:${r.campaign_id}`,
    { spend: Number(r.cost) || 0, clicks: Number(r.clicks) || 0, impressions: Number(r.impressions) || 0, views: Number(r.views) || 0 }]));
  const venda = new Map<string, { n: number; revenue: number; dia: Map<string, number> }>();
  for (const s of sales) {
    const k = String(s.utm_campaign);
    const cur = venda.get(k) || { n: 0, revenue: 0, dia: new Map() };
    cur.n += Number(s.n) || 0; cur.revenue += Number(s.revenue) || 0;
    cur.dia.set(String(s.dia), (cur.dia.get(String(s.dia)) || 0) + (Number(s.n) || 0));
    venda.set(k, cur);
  }
  const vendaAnt = new Map(salesAnt.map((s) => [String(s.utm_campaign), { n: Number(s.n) || 0, revenue: Number(s.revenue) || 0 }]));
  const funil = new Map<string, { visitas: number; checkouts: number }>();
  for (const r of funilRows) {
    const k = String(r.utm_campaign);
    const cur = funil.get(k) || { visitas: 0, checkouts: 0 };
    if (r.event_name === 'landing') cur.visitas += Number(r.n) || 0; else cur.checkouts += Number(r.n) || 0;
    funil.set(k, cur);
  }
  const ultimos7 = Array.from({ length: 7 }, (_, i) => format(subDays(parseISO(endDate), 6 - i), 'yyyy-MM-dd')).filter((d) => d >= (startDate < d7 ? d7 : startDate));

  const campaigns = metas
    .map((m) => {
      const cid = String(m.customer_id), camp = String(m.campaign_id), key = `${cid}:${camp}`;
      const g = gasto.get(key) || { spend: 0, clicks: 0, impressions: 0, conversions: 0, views: 0, dia: new Map<string, number>() };
      const v = venda.get(camp) || { n: 0, revenue: 0, dia: new Map<string, number>() };
      const s = settings.get(key);
      const produto = produtoDe(cid, camp);
      const cpaTarget = s?.cpa_target ?? (produto ? metaProduto.get(produto) ?? null : null);
      const cpa = v.n > 0 ? g.spend / v.n : null;
      const roas = g.spend > 0 ? v.revenue / g.spend : null;
      const f = funil.get(camp) || { visitas: 0, checkouts: 0 };
      const suspensa = MORTA.has(statusConta.get(cid) || '');
      const desconectada = semLogin.has(cid);
      // Sem login o painel não consegue agir na conta: para as telas vale como conta caída (nenhum botão de pausar ou orçamento).
      const contaCaiu = suspensa || desconectada;
      const limitada = String(m.primary_status || '') === 'LIMITED';
      const aprendendo = String(m.primary_status || '') === 'LEARNING';

      let veredito: Veredito; let porque: string;
      if (contaCaiu) { veredito = 'conta_caiu'; porque = suspensa ? 'A conta está suspensa no Google.' : 'A conta está desconectada do painel (sem login ou desativada): só o histórico aparece.'; }
      else if (String(m.status) !== 'ENABLED') { veredito = 'pausada'; porque = 'Campanha pausada.'; }
      else if (g.spend < 30) { veredito = 'sem_dados'; porque = 'Gastou menos de R$ 30 no período — cedo para julgar.'; }
      else if (aprendendo) { veredito = 'sem_dados'; porque = 'Em fase de aprendizado no Google — evite mexer.'; }
      // TRAVA DE SEGURANÇA: o Google conta muito mais conversão do que as vendas que chegaram
      // ao painel com o número desta campanha. O mais provável é a VENDA não estar chegando
      // (plataforma de pagamento sem webhook, UTM perdida no checkout) — não a campanha ser
      // ruim. Mandar "cortar" aqui mataria campanha boa por falta de dado nosso.
      else if (g.conversions >= 5 && v.n < g.conversions * 0.4) {
        veredito = 'conferir';
        porque = `O Google conta ${Math.round(g.conversions)} conversões e só ${v.n} venda(s) chegaram ao painel com o número desta campanha. `
          + 'A venda provavelmente não está chegando (plataforma sem webhook ou UTM perdida no checkout). NÃO decida por este CPA — confira em Conexões.';
      }
      else if (v.n === 0) {
        const limite = cpaTarget ? cpaTarget * 2 : 100;
        if (g.spend >= limite) { veredito = 'cortar'; porque = `Gastou R$ ${Math.round(g.spend)} e nenhuma venda real chegou com o número desta campanha.`; }
        else { veredito = 'atencao'; porque = `R$ ${Math.round(g.spend)} gastos e ainda nenhuma venda real.`; }
      } else if (cpaTarget) {
        if (cpa! <= cpaTarget * 0.8) { veredito = 'escalar'; porque = `CPA real R$ ${cpa!.toFixed(0)} — bem abaixo da meta de R$ ${cpaTarget.toFixed(0)}.${limitada ? ' E está LIMITADA pelo orçamento.' : ''}`; }
        else if (cpa! <= cpaTarget * 1.15) { veredito = 'manter'; porque = `CPA real R$ ${cpa!.toFixed(0)}, na meta de R$ ${cpaTarget.toFixed(0)}.`; }
        else if (cpa! <= cpaTarget * 1.6) { veredito = 'atencao'; porque = `CPA real R$ ${cpa!.toFixed(0)}, acima da meta de R$ ${cpaTarget.toFixed(0)}.`; }
        else { veredito = 'cortar'; porque = `CPA real R$ ${cpa!.toFixed(0)} — muito acima da meta de R$ ${cpaTarget.toFixed(0)}.`; }
      } else if (roas! >= 2) { veredito = 'escalar'; porque = `ROAS real ${roas!.toFixed(2)}x (sem meta de CPA definida).${limitada ? ' E está LIMITADA pelo orçamento.' : ''}`; }
      else if (roas! >= 1.3) { veredito = 'manter'; porque = `ROAS real ${roas!.toFixed(2)}x (sem meta de CPA definida).`; }
      else if (roas! >= 1) { veredito = 'atencao'; porque = `ROAS real ${roas!.toFixed(2)}x — no limite, antes de taxa e imposto.`; }
      else { veredito = 'cortar'; porque = `ROAS real ${roas!.toFixed(2)}x — perde dinheiro antes mesmo de taxa e imposto.`; }

      const gAnt = gastoAnt.get(key) || { spend: 0, clicks: 0, impressions: 0, views: 0 };
      const ga = gAnt.spend;
      const va = vendaAnt.get(camp) || { n: 0, revenue: 0 };
      return {
        id: key,
        google_campaign_id: camp,
        customer_id: cid,
        google_ads_account_id: formatCustomerId(cid),
        account_name: labels.get(cid) || String(m.account_label || cid),
        account_parent: papelDaConta(hierarquia, cid).subconta ? papelDaConta(hierarquia, cid).grupoNome : null,
        account_suspended: contaCaiu,
        account_disconnected: desconectada,
        account_risk: risco[cid] ? { score: risco[cid].score, level: risco[cid].level, reasons: risco[cid].reasons || [] } : null,
        name: String(m.name),
        status: String(m.status),
        campaign_type: String(m.channel_type || ''),
        bidding: m.bidding ? String(m.bidding) : null,
        primary_status: m.primary_status ? String(m.primary_status) : null,
        limited_by_budget: limitada,
        budget_shared: Number(m.budget_shared) === 1,
        daily_budget: Number(m.budget) || 0,
        cpa_target: cpaTarget,
        cpa_target_own: s?.cpa_target ?? null,
        product_id: produto,
        product_source: s?.product_source ?? null,
        spend: g.spend,
        revenue: v.revenue,
        sales: v.n,
        profit: v.revenue - g.spend,
        roas: roas ?? 0,
        conversions: g.conversions,
        cpa: cpa ?? 0,
        clicks: g.clicks,
        impressions: g.impressions,
        ctr: g.impressions > 0 ? (g.clicks / g.impressions) * 100 : 0,
        cpc: g.clicks > 0 ? g.spend / g.clicks : 0,
        cpm: g.impressions > 0 ? (g.spend / g.impressions) * 1000 : 0,
        // Campanha de video (Demand Gen / YouTube): quem parou para assistir, e a que preco.
        views: g.views,
        viewRate: g.impressions > 0 ? (g.views / g.impressions) * 100 : 0,
        cpv: g.views > 0 ? g.spend / g.views : 0,
        // Uso do orcamento: media DIARIA gasta nos dias em que a campanha gastou, sobre o orcamento.
        // Baixo com campanha boa = dinheiro na mesa; ~100% = pode estar limitada.
        usoOrcamento: Number(m.budget) > 0 && g.dia.size > 0 ? (g.spend / g.dia.size / Number(m.budget)) * 100 : null,
        // O que o Google diz custar cada conversao dele, para comparar com o CPA REAL.
        cpaGoogle: g.conversions > 0 ? g.spend / g.conversions : null,
        // de cada 100 cliques pagos, quantos viraram venda REAL
        taxaClique: g.clicks > 0 ? (v.n / g.clicks) * 100 : 0,
        // Funil (só quando pedido): do clique pago até a venda. Fuga na página = cliques pagos que nunca viraram visita
        // (a pessoa clicou e saiu antes da página carregar); passa de 0 só quando o Google contou mais cliques que visitas.
        visitas: f.visitas,
        checkouts: f.checkouts,
        fugaPagina: g.clicks > 0 && f.visitas > 0 ? Math.max(0, (1 - f.visitas / g.clicks) * 100) : g.clicks > 0 ? 100 : 0,
        custoCheckout: f.checkouts > 0 ? g.spend / f.checkouts : 0,
        cliquesPorVenda: v.n > 0 ? g.clicks / v.n : 0,
        checkoutsPorVenda: v.n > 0 ? f.checkouts / v.n : 0,
        roi: g.spend > 0 ? ((v.revenue - g.spend) / g.spend) * 100 : 0,
        margem: v.revenue > 0 ? ((v.revenue - g.spend) / v.revenue) * 100 : 0,
        // mesmas métricas no período anterior, para a variação
        prevMidia: {
          ctr: gAnt.impressions > 0 ? (gAnt.clicks / gAnt.impressions) * 100 : 0,
          cpm: gAnt.impressions > 0 ? (gAnt.spend / gAnt.impressions) * 1000 : 0,
          cpc: gAnt.clicks > 0 ? gAnt.spend / gAnt.clicks : 0,
          viewRate: gAnt.impressions > 0 ? (gAnt.views / gAnt.impressions) * 100 : 0,
          cpv: gAnt.views > 0 ? gAnt.spend / gAnt.views : 0,
        },
        prev: { spend: ga, sales: va.n, revenue: va.revenue, cpa: va.n > 0 ? ga / va.n : null },
        spark: ultimos7.map((d) => ({ date: d, spend: g.dia.get(d) || 0, sales: v.dia.get(d) || 0 })),
        veredito,
        porque,
      };
    })
    .filter((c) => !productId || c.product_id === productId)
    .sort((a, b) => b.spend - a.spend);

  const cobertura = { vendasTotais: Number(cobRows[0]?.total) || 0, vendasComCampanha: Number(cobRows[0]?.com_campanha) || 0 };
  return { campaigns, period, cobertura };
}
