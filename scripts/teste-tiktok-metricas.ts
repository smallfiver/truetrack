// AUTOTESTE das métricas do TikTok (src/lib/tiktok-metricas.ts). Não toca no banco real nem no TikTok:
// usa um relatório falso no formato do /report/integrated/get/ e um SQLite em memória (node:sqlite).
//   node scripts/teste-tiktok-metricas.ts        (Node 23.6+ tira os tipos sozinho; no 22 use --experimental-strip-types)
import type { LinhaDiaria } from '../src/lib/tiktok-metricas';

type Mod = typeof import('../src/lib/tiktok-metricas');
const M: Mod = await import(new URL('../src/lib/tiktok-metricas.ts', import.meta.url).href);

let falhas = 0;
let feitos = 0;
function confere(oQue: string, veio: unknown, esperado: unknown) {
  feitos += 1;
  const ok = typeof esperado === 'number' && typeof veio === 'number'
    ? Math.abs(veio - esperado) < 1e-9
    : JSON.stringify(veio) === JSON.stringify(esperado);
  if (!ok) { falhas += 1; console.log(`FALHOU ${oQue}\n    veio:     ${JSON.stringify(veio)}\n    esperado: ${JSON.stringify(esperado)}`); }
}

// Relatório falso: 2 anúncios (mesma campanha, grupos diferentes) x 2 dias. Números vêm como texto, "-" = sem dado.
const linhaRel = (ad: string, grupo: string, dia: string, m: Record<string, string>) => ({
  dimensions: { ad_id: ad, stat_time_day: `${dia} 00:00:00` },
  metrics: { campaign_id: '900', campaign_name: 'Camp A', adgroup_id: grupo, adgroup_name: `Grupo ${grupo}`, ad_name: `Ad ${ad}`, ...m },
});
const relatorio = {
  list: [
    linhaRel('1', '10', '2026-10-20', { spend: '10.00', impressions: '1000', clicks: '20', ctr: '2.00', cpm: '10.00', reach: '800', conversion: '2', result: '2',
      video_play_actions: '500', average_video_play: '4.0', video_watched_2s: '300', video_watched_6s: '100', video_views_p100: '50',
      likes: '30', comments: '5', shares: '2', follows: '1', profile_visits: '7', complete_payment: '2', value_per_complete_payment: '25.00',
      real_time_conversion: '3', total_pageview: '40', conversion_rate: '10.00', cost_per_conversion: '5.00', web_event_add_to_cart: '-' }),
    linhaRel('1', '10', '2026-10-21', { spend: '30.00', impressions: '3000', clicks: '30', ctr: '1.00', cpm: '10.00', reach: '2000', conversion: '1', result: '1',
      video_play_actions: '1500', average_video_play: '2.0', video_watched_2s: '900', video_watched_6s: '200', video_views_p100: '100',
      likes: '10', comments: '0', shares: '0', follows: '0', profile_visits: '3', complete_payment: '0', value_per_complete_payment: '-',
      real_time_conversion: '1', total_pageview: '60', web_event_add_to_cart: '4' }),
    linhaRel('2', '11', '2026-10-21', { spend: '60.00', impressions: '2000', clicks: '50', reach: '1500', conversion: '3', result: '3',
      video_play_actions: '1000', average_video_play: '3.0', video_watched_2s: '600', complete_payment: '1', value_per_complete_payment: '100.00' }),
    { dimensions: { stat_time_day: '2026-10-21 00:00:00' }, metrics: { spend: '99' } }, // sem ad_id: descartada
  ],
};

// ── 1. leitura de uma linha
const linhas = relatorio.list.map((r) => M.parsearLinha(r, 'ADV1', 'USD')).filter((l): l is LinhaDiaria => l !== null);
confere('linha sem ad_id é descartada', linhas.length, 3);
const l0 = linhas[0];
confere('data AAAA-MM-DD', l0.date, '2026-10-20');
confere('gasto vira número', l0.colunas.spend, 10);
confere('conversion → coluna conversions', l0.colunas.conversions, 2);
confere('tempo total de vídeo = médio x reproduções', l0.colunas.video_watch_time, 2000);
confere('valor da compra = valor por compra x compras', l0.colunas.complete_payment_value, 50);
confere('taxas e custos não vão para os extras', Object.keys(l0.extras).filter((k) => /rate|cost_per|ctr|cpm/.test(k)), []);
confere('extras somáveis guardados', l0.extras, { real_time_conversion: 3, total_pageview: 40 });
confere('"-" vira 0 e zero não é guardado', 'web_event_add_to_cart' in l0.extras, false);
confere('ids da campanha e do grupo', [l0.campaign_id, l0.adgroup_id, l0.ad_name], ['900', '10', 'Ad 1']);

// ── 2. gravação e leitura num SQLite em memória (mesmo SQL do D1)
const { DatabaseSync } = await import('node:sqlite' as string) as { DatabaseSync: new (p: string) => any };
const db = new DatabaseSync(':memory:');
db.exec(M.SQL_TABELA_DIARIA);
for (const s of M.SQL_INDICES_DIARIA) db.exec(s);
db.exec(M.SQL_TABELA_ENTIDADES);
db.prepare(M.SQL_UPSERT_DIARIA).run(M.paramUpsert(linhas));
confere('3 linhas gravadas', db.prepare('SELECT COUNT(*) AS n FROM upfiy_tiktok_daily').get().n, 3);
// regravar o mesmo dia com gasto novo atualiza, não duplica
const corrigida = { ...linhas[0], colunas: { ...linhas[0].colunas, spend: 12 } };
db.prepare(M.SQL_UPSERT_DIARIA).run(M.paramUpsert([corrigida]));
confere('upsert não duplica', db.prepare('SELECT COUNT(*) AS n FROM upfiy_tiktok_daily').get().n, 3);
confere('upsert atualiza o gasto', db.prepare("SELECT spend FROM upfiy_tiktok_daily WHERE ad_id = '1' AND date = '2026-10-20'").get().spend, 12);
db.prepare(M.SQL_UPSERT_DIARIA).run(M.paramUpsert([linhas[0]])); // volta ao original
const doBanco = db.prepare('SELECT * FROM upfiy_tiktok_daily').all() as Record<string, unknown>[];
confere('extras voltam do metrics_json', M.somasDaLinha(doBanco.find((r) => r.ad_id === '1' && r.date === '2026-10-20')!).real_time_conversion, 3);

// entidades: campanha ativa com orçamento diário, grupos, anúncios, e uma campanha nova ativa sem gasto
const ent = [
  { advertiser_id: 'ADV1', level: 'campaign', id: '900', campaign_id: '900', name: 'Camp A', operation_status: 'ENABLE', budget: 50, budget_mode: 'BUDGET_MODE_DAY' },
  { advertiser_id: 'ADV1', level: 'campaign', id: '901', campaign_id: '901', name: 'Camp Nova', operation_status: 'ENABLE', budget: 20, budget_mode: 'BUDGET_MODE_TOTAL' },
  { advertiser_id: 'ADV1', level: 'campaign', id: '902', campaign_id: '902', name: 'Camp Parada', operation_status: 'DISABLE' },
  { advertiser_id: 'ADV1', level: 'adgroup', id: '10', campaign_id: '900', adgroup_id: '10', name: 'Grupo 10', operation_status: 'DISABLE', budget: 30, budget_mode: 'BUDGET_MODE_DAY' },
  { advertiser_id: 'ADV1', level: 'adgroup', id: '11', campaign_id: '900', adgroup_id: '11', name: 'Grupo 11', operation_status: 'ENABLE', budget_mode: 'BUDGET_MODE_INFINITE' },
];
const contas = [{ id: 'ADV1', name: 'Conta 1', currency: 'USD', fator: 5 }];

// ── 3. agregação por campanha (USD → reais com fator 5)
const camps = M.agregar(doBanco, ent, contas, 'campanha');
const a = camps.find((c) => c.id === '900')!;
confere('campanhas: com gasto + ativa sem gasto (parada sem gasto fica fora)', camps.map((c) => c.id).sort(), ['900', '901']);
confere('gasto somado e em reais', a.somas.spend, (10 + 30 + 60) * 5);
confere('gasto por dia em reais', a.porDiaBrl, { '2026-10-20': 50, '2026-10-21': 450 });
confere('impressões somadas', a.somas.impressions, 6000);
confere('orçamento diário em reais', [a.budget, a.budgetBrl, a.status], [50, 250, 'ACTIVE']);
confere('orçamento TOTAL não é diário', camps.find((c) => c.id === '901')!.budget, null);
const d = M.derivar(a.somas);
confere('CTR = cliques ÷ impressões (não média de CTR)', d.ctr, (100 / 6000) * 100);
confere('CPC em reais', d.cpc, 500 / 100);
confere('CPM em reais', d.cpm, (500 / 6000) * 1000);
confere('CPA TikTok', d.cpaTikTok, 500 / 6);
confere('frequência = impressões ÷ alcance', d.frequencia, 6000 / 4300);
confere('tempo médio ponderado pelas reproduções', d.tempoMedioVideo, (2000 + 3000 + 3000) / 3000);
confere('engajamento', d.engajamento, 30 + 5 + 2 + 1 + 7 + 10 + 3);
confere('valor TikTok em reais', d.valorTikTok, (50 + 100) * 5);
confere('ROAS TikTok', d.roasTikTok, 750 / 500);
confere('extra somado entre dias', a.somas.real_time_conversion, 4);
confere('sem dado → taxa nula', M.derivar({}).ctr, null);

// ── 4. grupos da campanha e anúncios do grupo
const grupos = M.agregar(doBanco, ent, contas, 'grupo', '900');
confere('grupos da campanha 900', grupos.map((g) => [g.id, g.somas.spend]), [['11', 300], ['10', 200]]);
confere('grupo pausado', grupos.find((g) => g.id === '10')!.status, 'PAUSED');
confere('grupo de outra campanha não aparece', M.agregar(doBanco, ent, contas, 'grupo', '999').length, 0);
const ads = M.agregar(doBanco, ent, contas, 'anuncio', '10');
confere('anúncios do grupo 10', ads.map((x) => [x.id, x.name, x.somas.clicks]), [['1', 'Ad 1', 50]]);

// ── 5. datas
confere('65 dias em pedaços de 30', M.fatiarDatas('2026-01-01', '2026-03-06', 30), [['2026-01-01', '2026-01-30'], ['2026-01-31', '2026-03-01'], ['2026-03-02', '2026-03-06']]);
confere('um dia', M.fatiarDatas('2026-10-21', '2026-10-21'), [['2026-10-21', '2026-10-21']]);
confere('período invertido', M.fatiarDatas('2026-10-22', '2026-10-21'), []);
confere('hoje no fuso (UTC-3 às 01h UTC = dia anterior)', M.hojeNoFuso('America/Sao_Paulo', new Date('2026-10-22T01:00:00Z')), '2026-10-21');
confere('fuso inválido cai em São Paulo', M.hojeNoFuso('Fuso/Errado', new Date('2026-10-22T01:00:00Z')), '2026-10-21');
confere('menos dias', M.menosDias('2026-03-01', 1), '2026-02-28');
confere('orçamento diário fixo editável', M.ehOrcamentoDiario('BUDGET_MODE_DAY'), true);
confere('orçamento Smart+ (diário dinâmico) editável', M.ehOrcamentoDiario('BUDGET_MODE_DYNAMIC_DAILY_BUDGET'), true);
confere('orçamento total não editável', M.ehOrcamentoDiario('BUDGET_MODE_TOTAL'), false);
confere('sem orçamento próprio não editável', M.ehOrcamentoDiario(null), false);

console.log(falhas ? `\n${falhas} de ${feitos} conferências FALHARAM` : `OK: ${feitos} conferências passaram`);
process.exit(falhas ? 1 : 0);
