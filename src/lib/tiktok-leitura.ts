import { cacheGet, cacheSet } from './cache';
import { converterMoeda } from './fx';
import { listarContas, type TikTokAccountRow } from './tiktok-ads-d1';
import { agregar, type ContaInfo, type LinhaAgregada, type NivelMetrica } from './tiktok-metricas';
import { contasTikTokDoProduto, lerDiario, lerEntidades, sincronizadoEm } from './tiktok-sync';

// Leitura das métricas do TikTok a partir do D1 (tabela diária copiada por tiktok-sync.ts). Dinheiro em reais.

export type ErroConta = { conta: string; erro: string };

/** Contas (do produto, ou todas as ativas) com o fator para reais. Conta sem cotação vai para `erros`. */
async function contasComFator(produto: string | null) {
  const contas = produto ? await contasTikTokDoProduto(produto) : await listarContas(true);
  const erros: ErroConta[] = contas.filter((a) => a.lastError).map((a) => ({ conta: a.name, erro: String(a.lastError) }));
  const infos: ContaInfo[] = [];
  await Promise.all(contas.map(async (a) => {
    try {
      infos.push({ id: a.id, name: a.name, currency: a.currency, fator: (await converterMoeda(1, a.currency || 'BRL', 'BRL')).valor });
    } catch (e) {
      erros.push({ conta: a.name, erro: `Sem cotação de ${a.currency} para reais: ${e instanceof Error ? e.message : String(e)}` });
    }
  }));
  return { contas, infos, erros };
}

export async function metricasTikTok(produto: string | null, inicio: string, fim: string, nivel: NivelMetrica, parent?: string | null) {
  const { contas, infos, erros } = await contasComFator(produto);
  const ids = infos.map((c) => c.id);
  const [diario, entidades] = await Promise.all([lerDiario(ids, inicio, fim), lerEntidades(ids)]);
  return { contas, erros, entidades, linhas: agregar(diario, entidades, infos, nivel, parent), sincronizadoEm: sincronizadoEm(contas) };
}

export type CampanhaTikTokBrl = {
  accountId: string; accountName: string; id: string; name: string;
  status: LinhaAgregada['status']; rawStatus: string; budget: number | null; fator: number;
  spendBrl: number; porDiaBrl: Record<string, number>; cliques: number; impressoes: number; conversoes: number;
};

/**
 * Campanhas TikTok do produto para o painel (Resumo), lidas do banco. Guarda 30 s.
 * Mesmo formato que o painel já usava; `contas` serve para disparar a sincronia em segundo plano.
 */
export async function tiktokDoProduto(produto: string, inicio: string, fim: string): Promise<{ campanhas: CampanhaTikTokBrl[]; erros: ErroConta[]; contas: TikTokAccountRow[] }> {
  const chave = `tiktok-produto:${produto}:${inicio}:${fim}`;
  const hit = cacheGet<{ campanhas: CampanhaTikTokBrl[]; erros: ErroConta[]; contas: TikTokAccountRow[] }>(chave, 30_000);
  if (hit) return hit;
  const m = await metricasTikTok(produto, inicio, fim, 'campanha');
  const campanhas = m.linhas.map((l) => ({
    accountId: l.accountId, accountName: l.accountName, id: l.id, name: l.name, status: l.status, rawStatus: l.rawStatus,
    budget: l.budget, fator: l.fator, spendBrl: l.somas.spend ?? 0, porDiaBrl: l.porDiaBrl,
    cliques: l.somas.clicks ?? 0, impressoes: l.somas.impressions ?? 0, conversoes: l.somas.conversions ?? 0,
  }));
  const out = { campanhas, erros: m.erros, contas: m.contas };
  cacheSet(chave, out);
  return out;
}

/**
 * Gasto do TikTok por dia, em reais, de todas as contas ativas (ou só das etiquetadas com o produto). Entra no gasto do
 * Resumo e dos Relatórios, como a UTMify faz. Lê só a cópia no banco (upfiy_tiktok_daily); dia não sincronizado fica sem gasto.
 */
export async function gastoTikTokPorDia(produto: string | null, inicio: string, fim: string): Promise<Record<string, number>> {
  const m = await metricasTikTok(produto, inicio, fim, 'campanha');
  const out: Record<string, number> = {};
  for (const l of m.linhas) for (const [d, v] of Object.entries(l.porDiaBrl)) out[d] = (out[d] ?? 0) + v;
  return out;
}
