import { subDays, format } from 'date-fns';
import { d1Query } from '@/lib/d1';
import { gaqlForAccount, listLiveAccounts } from '@/lib/google-ads-d1';

// RECONCILIAR GASTO — a cópia local (upfiy_campaign_daily) alimenta o gasto, o ROAS e o lucro de todas as telas, mas
// tinha buracos nos primeiros dias de algumas campanhas (o gasto aparecia ~9% menor que o do Google, e o ROAS melhor
// do que é). Aqui a gente lê o Google Ads e regrava SÓ o que diverge, com o valor real dele. Nada é inventado.
// Só contas em REAIS: em outra moeda o valor do Google não é comparável com o que já está salvo (não mexe, só avisa).

export type ResultadoReconciliacao = {
  dias: number; contas: number; verificadas: number; linhasCorrigidas: number; linhasNovas: number;
  gastoAntes: number; gastoDepois: number; puladas: string[]; erros: string[];
};

let ultima = 0;
/** Só roda de novo depois de `minutos` (a tela de Campanhas chama isso em segundo plano ao abrir). */
export function podeReconciliar(minutos = 30) {
  return Date.now() - ultima > minutos * 60_000;
}

export async function reconciliarGasto(dias = 35): Promise<ResultadoReconciliacao> {
  ultima = Date.now();
  const hoje = new Date(Date.now() - 3 * 3600_000);
  const fim = format(hoje, 'yyyy-MM-dd');
  const ini = format(subDays(hoje, dias - 1), 'yyyy-MM-dd');
  const contas = await listLiveAccounts();
  const r: ResultadoReconciliacao = { dias, contas: contas.length, verificadas: 0, linhasCorrigidas: 0, linhasNovas: 0, gastoAntes: 0, gastoDepois: 0, puladas: [], erros: [] };

  const existentes = await d1Query(
    'SELECT customer_id, campaign_id, date, cost, clicks, impressions FROM upfiy_campaign_daily WHERE date BETWEEN ? AND ?', [ini, fim]
  );
  const base = new Map(existentes.map((e) => [`${e.customer_id}:${e.campaign_id}:${e.date}`, e]));

  await Promise.all(
    contas.map(async (acc: any) => {
      try {
        const cur = await gaqlForAccount(acc, 'SELECT customer.currency_code FROM customer');
        const moeda = cur[0]?.customer?.currencyCode;
        if (moeda && moeda !== 'BRL') { r.puladas.push(`${acc.label} (${moeda})`); return; }
        const rows = await gaqlForAccount(
          acc,
          `SELECT campaign.id, segments.date, metrics.cost_micros, metrics.clicks, metrics.impressions, metrics.conversions, metrics.video_trueview_views
           FROM campaign WHERE segments.date BETWEEN '${ini}' AND '${fim}' AND metrics.impressions > 0`
        );
        r.verificadas++;
        for (const x of rows) {
          const cid = String(acc.customerId), camp = String(x.campaign?.id), data = String(x.segments?.date);
          const cost = Math.round(((Number(x.metrics?.costMicros) || 0) / 1_000_000) * 100) / 100;
          const clicks = Number(x.metrics?.clicks) || 0, impr = Number(x.metrics?.impressions) || 0;
          const antes = base.get(`${cid}:${camp}:${data}`);
          const antesCusto = Number(antes?.cost) || 0;
          r.gastoAntes += antesCusto; r.gastoDepois += cost;
          if (antes && Math.abs(antesCusto - cost) < 0.02 && Number(antes.clicks) === clicks && Number(antes.impressions) === impr) continue;
          await d1Query(
            `INSERT INTO upfiy_campaign_daily (customer_id, campaign_id, date, cost, clicks, impressions, conversions, views) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
             ON CONFLICT(customer_id, campaign_id, date) DO UPDATE SET cost = excluded.cost, clicks = excluded.clicks, impressions = excluded.impressions,
               conversions = excluded.conversions, views = excluded.views`,
            [cid, camp, data, cost, clicks, impr, Number(x.metrics?.conversions) || 0, Number(x.metrics?.videoTrueviewViews) || 0]
          );
          if (antes) r.linhasCorrigidas++; else r.linhasNovas++;
        }
      } catch (e: any) {
        r.erros.push(`${acc.label}: ${String(e?.message || e).slice(0, 140)}`);
      }
    })
  );
  r.gastoAntes = Math.round(r.gastoAntes); r.gastoDepois = Math.round(r.gastoDepois);
  return r;
}
