import { d1Query } from './d1';
import { chamar, garantirTabela, listarContas, OrcamentoNaoSuportado, registrarErro, todasAsPaginas, TikTokApiError, type TikTokAccountRow } from './tiktok-ads-d1';
import {
  METRICAS_RELATORIO, SQL_INDICES_DIARIA, SQL_TABELA_DIARIA, SQL_TABELA_ENTIDADES, SQL_UPSERT_DIARIA,
  fatiarDatas, hojeNoFuso, menosDias, paramUpsert, parsearLinha, type LinhaDiaria,
} from './tiktok-metricas';

/**
 * Cópia das métricas do TikTok para o D1 (como o Google faz em upfiy_campaign_daily):
 *  - upfiy_tiktok_daily: uma linha por conta + anúncio + dia (fuso da conta);
 *  - upfiy_tiktok_entities: campanhas, grupos e anúncios (status, orçamento, lance).
 * As telas leem SÓ do banco. A leitura dispara uma sincronia em segundo plano quando a conta
 * está há mais de 15 min sem sincronizar. NÃO TESTADO contra o TikTok (sem conta conectada).
 */

export const IDADE_MAXIMA_MS = 15 * 60_000;
const DIAS_PRIMEIRA = 30;
const DIAS_REFRESCO = 3;
const LOTE_UPSERT = 40;
const CONCORRENCIA_CONTAS = 2;
const ERRO_RELATORIO_GRANDE = 40067; // "query too large": o TikTok pede período menor

let tabelasProntas = false;
export async function garantirTabelasMetricas() {
  if (tabelasProntas) return;
  await garantirTabela();
  await d1Query(SQL_TABELA_DIARIA);
  for (const sql of SQL_INDICES_DIARIA) await d1Query(sql);
  await d1Query(SQL_TABELA_ENTIDADES);
  tabelasProntas = true;
}

async function gravarDiario(linhas: LinhaDiaria[]) {
  for (let i = 0; i < linhas.length; i += LOTE_UPSERT) {
    await d1Query(SQL_UPSERT_DIARIA, [paramUpsert(linhas.slice(i, i + LOTE_UPSERT))]);
  }
}

async function relatorio(acc: TikTokAccountRow, inicio: string, fim: string): Promise<any[]> {
  return todasAsPaginas('/report/integrated/get/', acc._token, {
    advertiser_id: acc.id,
    service_type: 'AUCTION',
    report_type: 'BASIC',
    data_level: 'AUCTION_AD',
    dimensions: ['ad_id', 'stat_time_day'],
    metrics: METRICAS_RELATORIO,
    start_date: inicio,
    end_date: fim,
    // inclui anúncio apagado: o gasto dele também conta
    filtering: [{ field_name: 'ad_status', filter_type: 'IN', filter_value: JSON.stringify(['STATUS_ALL']) }],
  }, 1000, 100);
}

/** Relatório de um período; se o TikTok disser que é grande demais, pede dia a dia. */
async function relatorioSeguro(acc: TikTokAccountRow, inicio: string, fim: string): Promise<any[]> {
  try {
    return await relatorio(acc, inicio, fim);
  } catch (e) {
    if (!(e instanceof TikTokApiError) || e.code !== ERRO_RELATORIO_GRANDE || inicio === fim) throw e;
    const out: any[] = [];
    for (const [a] of fatiarDatas(inicio, fim, 1)) out.push(...(await relatorio(acc, a, a)));
    return out;
  }
}

const texto = (v: unknown) => (v == null || v === '' ? null : String(v));
const valor = (v: unknown) => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));

async function gravarEntidades(acc: TikTokAccountRow) {
  const [camps, grupos, ads] = await Promise.all([
    todasAsPaginas('/campaign/get/', acc._token, { advertiser_id: acc.id, fields: ['campaign_id', 'campaign_name', 'operation_status', 'secondary_status', 'budget', 'budget_mode', 'objective_type'] }, 100, 100),
    todasAsPaginas('/adgroup/get/', acc._token, { advertiser_id: acc.id }, 100, 100),
    todasAsPaginas('/ad/get/', acc._token, { advertiser_id: acc.id }, 100, 100),
  ]);
  const linhas = [
    ...camps.map((c) => ({ level: 'campaign', id: c.campaign_id, campaign_id: c.campaign_id, adgroup_id: null, name: c.campaign_name, x: c })),
    ...grupos.map((g) => ({ level: 'adgroup', id: g.adgroup_id, campaign_id: g.campaign_id, adgroup_id: g.adgroup_id, name: g.adgroup_name, x: g })),
    ...ads.map((a) => ({ level: 'ad', id: a.ad_id, campaign_id: a.campaign_id, adgroup_id: a.adgroup_id, name: a.ad_name, x: a })),
  ].filter((l) => l.id != null).map((l) => ({
    advertiser_id: acc.id, level: l.level, id: String(l.id), campaign_id: texto(l.campaign_id), adgroup_id: texto(l.adgroup_id), name: texto(l.name),
    operation_status: texto(l.x.operation_status), secondary_status: texto(l.x.secondary_status),
    budget: valor(l.x.budget), budget_mode: texto(l.x.budget_mode), bid_type: texto(l.x.bid_type),
    bid_price: valor(l.x.bid_price) ?? valor(l.x.conversion_bid_price), optimization_goal: texto(l.x.optimization_goal),
    placements: Array.isArray(l.x.placements) ? JSON.stringify(l.x.placements) : texto(l.x.placement_type),
  }));
  const campos = ['advertiser_id', 'level', 'id', 'campaign_id', 'adgroup_id', 'name', 'operation_status', 'secondary_status', 'budget', 'budget_mode', 'bid_type', 'bid_price', 'optimization_goal', 'placements'];
  const sql = `INSERT INTO upfiy_tiktok_entities (${campos.join(', ')}, updated_at)
    SELECT ${campos.map((c) => `json_extract(value, '$.${c}')`).join(', ')}, CURRENT_TIMESTAMP FROM json_each(?) WHERE true
    ON CONFLICT(advertiser_id, level, id) DO UPDATE SET ${campos.slice(3).map((c) => `${c} = excluded.${c}`).join(', ')}, updated_at = CURRENT_TIMESTAMP`;
  for (let i = 0; i < linhas.length; i += LOTE_UPSERT) await d1Query(sql, [JSON.stringify(linhas.slice(i, i + LOTE_UPSERT))]);
}

const emAndamento = new Map<string, Promise<{ linhas: number }>>();

/**
 * Puxa o relatório por anúncio e por dia dos últimos `dias` (padrão: 30 na primeira vez, 3 depois),
 * grava, e atualiza campanhas/grupos/anúncios. Uma sincronia por conta de cada vez.
 */
export function sincronizarConta(acc: TikTokAccountRow, dias?: number): Promise<{ linhas: number }> {
  const rodando = emAndamento.get(acc.id);
  if (rodando) return rodando;
  const p = (async () => {
    await garantirTabelasMetricas();
    const n = Math.min(365, Math.max(1, Math.round(dias ?? (acc.lastSyncedAt ? DIAS_REFRESCO : DIAS_PRIMEIRA))));
    const fim = hojeNoFuso(acc.timezone);
    let total = 0;
    try {
      for (const [a, b] of fatiarDatas(menosDias(fim, n - 1), fim, 30)) {
        const linhas = (await relatorioSeguro(acc, a, b))
          .map((r) => parsearLinha(r, acc.id, acc.currency))
          .filter((l): l is LinhaDiaria => l !== null);
        await gravarDiario(linhas);
        total += linhas.length;
      }
      await gravarEntidades(acc);
      await d1Query('UPDATE upfiy_tiktok_accounts SET last_synced_at = CURRENT_TIMESTAMP, last_error = NULL, updated_at = CURRENT_TIMESTAMP WHERE id = ?', [acc.id]);
      return { linhas: total };
    } catch (e) {
      await registrarErro(acc.id, e instanceof Error ? e.message : String(e));
      throw e;
    }
  })().finally(() => emAndamento.delete(acc.id));
  emAndamento.set(acc.id, p);
  return p;
}

/** Sincroniza várias contas, poucas ao mesmo tempo (limite de chamadas do TikTok). Erro de uma não para as outras. */
export async function sincronizarContas(contas: TikTokAccountRow[], dias?: number) {
  const resultado: { conta: string; linhas?: number; erro?: string }[] = [];
  const fila = [...contas];
  await Promise.all(Array.from({ length: Math.min(CONCORRENCIA_CONTAS, fila.length) }, async () => {
    for (let acc = fila.shift(); acc; acc = fila.shift()) {
      try {
        resultado.push({ conta: acc.name, ...(await sincronizarConta(acc, dias)) });
      } catch (e) {
        resultado.push({ conta: acc.name, erro: e instanceof Error ? e.message : String(e) });
      }
    }
  }));
  return resultado;
}

const msDoSqlite = (v: string | null) => (v ? Date.parse(String(v).replace(' ', 'T') + (String(v).includes('Z') ? '' : 'Z')) : NaN);

/** Contas paradas há mais de 15 min (ou nunca sincronizadas). */
export function contasVelhas(contas: TikTokAccountRow[], agora = Date.now()) {
  return contas.filter((a) => {
    const t = msDoSqlite(a.lastSyncedAt);
    return !Number.isFinite(t) || agora - t > IDADE_MAXIMA_MS;
  });
}

/** Sincronia mais antiga entre as contas (o que a tela mostra como "atualizado há X min"). */
export function sincronizadoEm(contas: TikTokAccountRow[]): string | null {
  const ts = contas.map((a) => msDoSqlite(a.lastSyncedAt));
  if (!ts.length || ts.some((t) => !Number.isFinite(t))) return null;
  return new Date(Math.min(...ts)).toISOString();
}

/** Para usar dentro de after(): sincroniza em segundo plano as contas velhas, sem quebrar nada. */
export async function sincronizarVelhas(contas: TikTokAccountRow[]) {
  const velhas = contasVelhas(contas);
  if (velhas.length) await sincronizarContas(velhas).catch(() => { /* erro já fica em last_error */ });
}

/** Contas ativas ligadas a um produto (etiqueta em products). */
export async function contasTikTokDoProduto(produto: string) {
  const alvo = produto.trim().toLowerCase();
  return (await listarContas(true)).filter((a) => a.products.some((p) => p.trim().toLowerCase() === alvo));
}

// ─── Leitura ──────────────────────────────────────────────────────────────────

export async function lerDiario(contaIds: string[], inicio: string, fim: string) {
  if (!contaIds.length) return [];
  await garantirTabelasMetricas();
  return d1Query(
    `SELECT * FROM upfiy_tiktok_daily WHERE advertiser_id IN (${contaIds.map(() => '?').join(',')}) AND date BETWEEN ? AND ?`,
    [...contaIds, inicio, fim]
  );
}

export async function lerEntidades(contaIds: string[]) {
  if (!contaIds.length) return [];
  await garantirTabelasMetricas();
  return d1Query(`SELECT * FROM upfiy_tiktok_entities WHERE advertiser_id IN (${contaIds.map(() => '?').join(',')})`, contaIds);
}

// ─── Ações nos três níveis (mudam conta de verdade: só por clique do usuário) ─

export type Nivel = 'campanha' | 'grupo' | 'anuncio';

export async function mudarStatusNivel(acc: TikTokAccountRow, nivel: Nivel, id: string, ativo: boolean) {
  const operation_status = ativo ? 'ENABLE' : 'DISABLE';
  if (nivel === 'campanha') return chamar('POST', '/campaign/status/update/', acc._token, { advertiser_id: acc.id, campaign_ids: [id], operation_status });
  if (nivel === 'grupo') return chamar('POST', '/adgroup/status/update/', acc._token, { advertiser_id: acc.id, adgroup_ids: [id], operation_status });
  return chamar('POST', '/ad/status/update/', acc._token, { advertiser_id: acc.id, ad_ids: [id], operation_status });
}

/** Orçamento diário do grupo de anúncios (/adgroup/update/ com budget). Só grupo com orçamento DIÁRIO próprio. */
export async function mudarOrcamentoGrupo(acc: TikTokAccountRow, adgroupId: string, valorDia: number) {
  if (!(valorDia > 0) || !Number.isFinite(valorDia)) throw new OrcamentoNaoSuportado('Informe um orçamento maior que zero.');
  const lista = await chamar('GET', '/adgroup/get/', acc._token, { advertiser_id: acc.id, filtering: { adgroup_ids: [adgroupId] } });
  const g = (lista?.list ?? [])[0];
  if (!g) throw new OrcamentoNaoSuportado('Grupo de anúncios não encontrado nesta conta do TikTok.');
  const modo = String(g.budget_mode ?? '');
  if (modo === 'BUDGET_MODE_TOTAL') throw new OrcamentoNaoSuportado('Este grupo usa orçamento TOTAL (vitalício), não diário. Mude no Gerenciador do TikTok.');
  if (modo !== 'BUDGET_MODE_DAY') throw new OrcamentoNaoSuportado('Este grupo não tem orçamento próprio: o orçamento fica na campanha (CBO). Mude na campanha.');
  return chamar('POST', '/adgroup/update/', acc._token, { advertiser_id: acc.id, adgroup_id: adgroupId, budget: Math.round(valorDia * 100) / 100 });
}

/** Grava na hora o status novo no banco, para a tela não mostrar o antigo até a próxima sincronia. */
export async function anotarStatus(accId: string, nivel: Nivel, id: string, ativo: boolean) {
  const level = nivel === 'campanha' ? 'campaign' : nivel === 'grupo' ? 'adgroup' : 'ad';
  await d1Query('UPDATE upfiy_tiktok_entities SET operation_status = ?, updated_at = CURRENT_TIMESTAMP WHERE advertiser_id = ? AND level = ? AND id = ?',
    [ativo ? 'ENABLE' : 'DISABLE', accId, level, id]).catch(() => {});
}

export async function anotarOrcamento(accId: string, nivel: 'campanha' | 'grupo', id: string, budget: number) {
  await d1Query('UPDATE upfiy_tiktok_entities SET budget = ?, updated_at = CURRENT_TIMESTAMP WHERE advertiser_id = ? AND level = ? AND id = ?',
    [budget, accId, nivel === 'campanha' ? 'campaign' : 'adgroup', id]).catch(() => {});
}
