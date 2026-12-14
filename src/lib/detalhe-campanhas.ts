import { d1Query } from '@/lib/d1';
import { cacheEsquecer, cacheOuBusca } from '@/lib/cache';
import { gaqlForAccount, listLiveAccounts } from '@/lib/google-ads-d1';

// DETALHE DA CAMPANHA — grupos de anúncio, anúncios e palavras-chave direto do Google Ads (consulta ao vivo,
// por conta), cruzados com as vendas REAIS do rastreamento pelas UTMs do nosso padrão:
//   utm_campaign = id da campanha · utm_medium = id do grupo · utm_content = id do anúncio · utm_term = "<canal>::<palavra>"
// Sem espelho novo no banco: quem abre a aba paga uma consulta por conta (a tela guarda o resultado por período).

export type Nivel = 'grupos' | 'anuncios' | 'palavras';

export type LinhaDetalhe = {
  id: string;
  nome: string;
  detalhe: string;            // tipo do anúncio / tipo de correspondência
  status: string;
  campanhaId: string;
  campanha: string;
  conta: string;
  grupo: string;
  spend: number;
  impressions: number;
  clicks: number;
  ctr: number;
  cpc: number;
  vendas: number;
  receita: number;
  cpa: number | null;
  roas: number | null;
  lucro: number;
};

const num = (v: any) => Number(v) || 0;
const METRICAS = 'metrics.cost_micros, metrics.impressions, metrics.clicks';
const DENTRO = 'metrics.impressions > 0';

// Mesma limpeza do ranking de criativos: alguns checkouts devolvem utm_content como "<id>::<gclid>::".
const SQL_ANUNCIO = `CASE WHEN instr(utm_content, '::') > 0 THEN substr(utm_content, 1, instr(utm_content, '::') - 1) ELSE utm_content END`;
const SQL_PALAVRA = `lower(trim(CASE WHEN instr(utm_term, '::') > 0 THEN substr(utm_term, instr(utm_term, '::') + 2) ELSE utm_term END))`;

// A resposta do Google de cada conta (uma consulta POR CONTA a cada clique na aba, 13+ de cada vez, sem cache) fica guardada
// 10 min por conta + nível + período. Vale para qualquer produto e campanha, porque o produto só filtra as VENDAS — e as
// vendas continuam lidas na hora. O botão "Atualizar" da tela manda `atualizar=1` (opcoes.forcar) e força a leitura nova.
// Conta que deu erro não fica guardada: é tentada de novo no próximo pedido.
const TTL_GOOGLE_MS = 10 * 60_000;

export async function detalheCampanhas(nivel: Nivel, startDate: string, endDate: string, desdeUtc: string, ateUtc: string, produto?: string | null, opcoes: { forcar?: boolean } = {}) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate) || !/^\d{4}-\d{2}-\d{2}$/.test(endDate)) throw new Error('Data inválida.');
  const guardado = `detalhe-google:${nivel}:${startDate}:${endDate}:`;
  if (opcoes.forcar) cacheEsquecer(guardado);
  const W = `segments.date BETWEEN '${startDate}' AND '${endDate}'`;
  const contas = await listLiveAccounts();
  const erros: string[] = [];
  const linhas = new Map<string, LinhaDetalhe>();

  const consulta =
    nivel === 'grupos'
      ? `SELECT ad_group.id, ad_group.name, ad_group.status, campaign.id, campaign.name, ${METRICAS} FROM ad_group WHERE ${W} AND ${DENTRO}`
      : nivel === 'anuncios'
        ? `SELECT ad_group_ad.ad.id, ad_group_ad.ad.name, ad_group_ad.ad.type, ad_group_ad.status, ad_group.name, campaign.id, campaign.name, ${METRICAS}
           FROM ad_group_ad WHERE ${W} AND ${DENTRO}`
        : `SELECT ad_group_criterion.criterion_id, ad_group_criterion.keyword.text, ad_group_criterion.keyword.match_type, ad_group_criterion.status,
                  ad_group.name, campaign.id, campaign.name, ${METRICAS}
           FROM keyword_view WHERE ${W} AND ${DENTRO}`;

  await Promise.all(
    contas.map(async (acc: any) => {
      try {
        const rows = await cacheOuBusca(`${guardado}${acc.customerId}`, TTL_GOOGLE_MS, () => gaqlForAccount(acc, consulta));
        for (const r of rows) {
          const camp = String(r.campaign?.id);
          let id: string, nome: string, detalhe = '', status = '', chave: string;
          if (nivel === 'grupos') {
            id = String(r.adGroup.id); nome = r.adGroup.name || `Grupo ${id}`; status = r.adGroup.status || '';
            chave = `${acc.customerId}:${id}`;
          } else if (nivel === 'anuncios') {
            const ad = r.adGroupAd?.ad || {};
            id = String(ad.id); nome = ad.name || `Anúncio ${id}`; detalhe = String(ad.type || '').replace(/_/g, ' ').toLowerCase(); status = r.adGroupAd?.status || '';
            chave = `${acc.customerId}:${id}`;
          } else {
            const k = r.adGroupCriterion?.keyword || {};
            id = String(r.adGroupCriterion?.criterionId); nome = k.text || `Palavra ${id}`; detalhe = String(k.matchType || '').toLowerCase(); status = r.adGroupCriterion?.status || '';
            // a mesma palavra em grupos diferentes é linha diferente; as vendas ligam por campanha + texto
            chave = `${acc.customerId}:${camp}:${r.adGroup?.name}:${id}`;
          }
          const cur = linhas.get(chave) || {
            id, nome, detalhe, status, campanhaId: camp, campanha: r.campaign?.name || camp, conta: acc.label,
            grupo: nivel === 'grupos' ? '' : r.adGroup?.name || '',
            spend: 0, impressions: 0, clicks: 0, ctr: 0, cpc: 0, vendas: 0, receita: 0, cpa: null, roas: null, lucro: 0,
          };
          cur.spend += num(r.metrics?.costMicros) / 1_000_000;
          cur.impressions += num(r.metrics?.impressions);
          cur.clicks += num(r.metrics?.clicks);
          linhas.set(chave, cur);
        }
      } catch (e: any) {
        erros.push(`${acc.label}: ${String(e?.message || e).slice(0, 160)}`);
      }
    })
  );

  // Vendas reais do período (compra principal conta como venda; a receita soma bump/upsell, igual à tela de campanhas).
  const filtroProduto = produto ? ' AND product_name = ?' : '';
  const args = [desdeUtc, ateUtc, ...(produto ? [produto] : [])];
  const base = `FROM purchases WHERE event_name = 'purchase' AND created_at BETWEEN ? AND ?${filtroProduto}`;
  const N = `SUM(CASE WHEN COALESCE(purchase_type, 'front') = 'front' THEN 1 ELSE 0 END)`;
  const vendas =
    nivel === 'grupos'
      ? await d1Query(`SELECT utm_medium AS k, ${N} AS n, COALESCE(SUM(__BRL__), 0) AS v ${base} AND COALESCE(utm_medium, '') GLOB '[0-9]*' GROUP BY k`, args)
      : nivel === 'anuncios'
        ? await d1Query(`SELECT ${SQL_ANUNCIO} AS k, ${N} AS n, COALESCE(SUM(__BRL__), 0) AS v ${base} AND COALESCE(utm_content, '') != '' GROUP BY k`, args)
        : await d1Query(`SELECT COALESCE(utm_campaign, '') AS c, ${SQL_PALAVRA} AS k, ${N} AS n, COALESCE(SUM(__BRL__), 0) AS v ${base} AND instr(COALESCE(utm_term, ''), '::') > 0 GROUP BY c, k`, args);

  const porId = new Map<string, { n: number; v: number }>();
  for (const s of vendas) porId.set(nivel === 'palavras' ? `${s.c}|${s.k}` : String(s.k), { n: num(s.n), v: num(s.v) });

  // Uma venda vale para um grupo/anúncio só (o id é único no Google); na palavra, a chave é campanha + texto,
  // então a mesma palavra em dois grupos da mesma campanha dividiria a venda — por isso ela vai só na primeira linha.
  const usada = new Set<string>();
  const lista = Array.from(linhas.values()).map((l) => {
    const k = nivel === 'palavras' ? `${l.campanhaId}|${l.nome.toLowerCase().trim()}` : l.id;
    const v = usada.has(k) ? undefined : porId.get(k);
    if (v) usada.add(k);
    l.vendas = v?.n || 0;
    l.receita = v?.v || 0;
    l.ctr = l.impressions ? (l.clicks / l.impressions) * 100 : 0;
    l.cpc = l.clicks ? l.spend / l.clicks : 0;
    l.cpa = l.vendas && l.spend ? l.spend / l.vendas : null;
    l.roas = l.spend ? l.receita / l.spend : null;
    l.lucro = l.receita - l.spend;
    return l;
  });
  lista.sort((a, b) => b.spend - a.spend);
  return { linhas: lista, erros, contas: contas.length };
}

// Data de criação de cada campanha (campaign.start_date). Uma consulta leve por conta; guarda 1 hora na memória.
let cacheCriacao: { em: number; mapa: Record<string, string> } | null = null;
export async function datasDeCriacao(): Promise<{ mapa: Record<string, string>; erros: string[] }> {
  if (cacheCriacao && Date.now() - cacheCriacao.em < 3600_000) return { mapa: cacheCriacao.mapa, erros: [] };
  const mapa: Record<string, string> = {};
  const erros: string[] = [];
  const contas = await listLiveAccounts();
  await Promise.all(
    contas.map(async (acc: any) => {
      try {
        // A API nova trocou start_date por start_date_time ("2026-05-12 00:00:00"); o campo antigo dá "invalid argument".
        for (const r of await gaqlForAccount(acc, `SELECT campaign.id, campaign.start_date_time FROM campaign WHERE campaign.status != 'REMOVED'`)) {
          const d = r.campaign?.startDateTime;
          if (d) mapa[`${acc.customerId}:${r.campaign.id}`] = String(d).slice(0, 10);
        }
      } catch (e: any) { erros.push(`${acc.label}: ${String(e?.message || e).slice(0, 200)}`); }
    })
  );
  if (Object.keys(mapa).length) cacheCriacao = { em: Date.now(), mapa }; // resposta vazia não fica guardada
  return { mapa, erros };
}
