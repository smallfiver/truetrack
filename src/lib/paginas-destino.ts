import { d1Query } from '@/lib/d1';
import { gaqlForAccount, listLiveAccounts } from '@/lib/google-ads-d1';

// PÁGINAS DE DESTINO × RASTREIO — para cada página (domínio) que recebe clique pago, quantas visitas o rastreamento gravou.
// Página com muito clique e quase nenhuma visita = script de rastreio não está instalado (ou não está disparando) nela.
// Só leitura: cliques/gasto vêm do Google (URL final dos anúncios), visitas vêm do banco (evento landing).

export type PaginaDestino = {
  host: string; cliques: number; gasto: number; campanhas: number; contas: string[];
  visitas: number; situacao: 'ok' | 'sem_rastreio' | 'parcial' | 'pouco_clique';
};

const hostDe = (u: string) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return ''; } };

export async function paginasDeDestino(startDate: string, endDate: string, desdeUtc: string, ateUtc: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate) || !/^\d{4}-\d{2}-\d{2}$/.test(endDate)) throw new Error('Data inválida.');
  const contas = await listLiveAccounts();
  const erros: string[] = [];
  const porHost = new Map<string, { cliques: number; gasto: number; camps: Set<string>; contas: Set<string> }>();

  await Promise.all(
    contas.map(async (acc: any) => {
      try {
        const rows = await gaqlForAccount(
          acc,
          `SELECT ad_group_ad.ad.final_urls, campaign.id, metrics.clicks, metrics.cost_micros
           FROM ad_group_ad WHERE segments.date BETWEEN '${startDate}' AND '${endDate}' AND metrics.clicks > 0`
        );
        for (const r of rows) {
          const host = hostDe((r.adGroupAd?.ad?.finalUrls || [])[0] || '');
          if (!host) continue;
          const cur = porHost.get(host) || { cliques: 0, gasto: 0, camps: new Set<string>(), contas: new Set<string>() };
          cur.cliques += Number(r.metrics?.clicks) || 0;
          cur.gasto += (Number(r.metrics?.costMicros) || 0) / 1_000_000;
          cur.camps.add(`${acc.customerId}:${r.campaign?.id}`); cur.contas.add(acc.label);
          porHost.set(host, cur);
        }
      } catch (e: any) {
        erros.push(`${acc.label}: ${String(e?.message || e).slice(0, 120)}`);
      }
    })
  );

  const visitas = await d1Query(
    `SELECT replace(COALESCE(hostname, ''), 'www.', '') AS host, COUNT(*) AS n FROM events INDEXED BY idx_events_created
     WHERE created_at BETWEEN ? AND ? AND event_name = 'landing' GROUP BY host`, [desdeUtc, ateUtc]
  ).catch(() => [] as any[]);
  const vis = new Map(visitas.map((v) => [String(v.host), Number(v.n) || 0]));

  const paginas: PaginaDestino[] = [...porHost.entries()].map(([host, v]) => {
    const n = vis.get(host) || 0;
    const situacao: PaginaDestino['situacao'] = v.cliques < 30 ? 'pouco_clique' : n >= v.cliques * 0.4 ? 'ok' : n >= v.cliques * 0.1 ? 'parcial' : 'sem_rastreio';
    return { host, cliques: v.cliques, gasto: Math.round(v.gasto * 100) / 100, campanhas: v.camps.size, contas: [...v.contas], visitas: n, situacao };
  }).sort((a, b) => b.gasto - a.gasto);
  return { paginas, erros };
}
