import { d1Query } from '@/lib/d1';
import { gaqlForAccount, listConversionActions, mutateGoogleAds } from '@/lib/google-ads-d1';
import { situacaoTagNativa, montarOpsTagNativa, pfDoNome, NOME_META_COMPRA, type AcaoConv, type MetaConv } from '@/lib/tag-nativa-regras';

// Tag NATIVA de compra + "META COMPRA" (regras em tag-nativa-regras.ts). Substitui a criação da "TAG TrueTrack - Compra":
// o painel não cria mais essa ação em lugar nenhum (decisão do dono, 16/11/2026). As que já existem ficam como estão.
// O envio das vendas (conversion_action_id / upload) NÃO passa por aqui.
export { NOME_META_COMPRA };

// Guarda a última leitura de cada conta: as telas de checagem (Controle de contas, checklist, contas do produto)
// leem daqui em vez de perguntar ao Google por conta toda vez.
let tabelaPronta = false;
async function garantirTabela() {
  if (tabelaPronta) return;
  await d1Query('CREATE TABLE IF NOT EXISTS upfiy_tag_nativa (customer_id TEXT PRIMARY KEY, tag_id TEXT, tag_nome TEXT, meta_nome TEXT, pronto INTEGER NOT NULL DEFAULT 0, atualizado TEXT)');
  tabelaPronta = true;
}
async function gravar(cid: string, tagId: string | null, tagNome: string | null, metaNome: string | null, pronto: boolean) {
  await garantirTabela();
  await d1Query(`INSERT INTO upfiy_tag_nativa (customer_id, tag_id, tag_nome, meta_nome, pronto, atualizado) VALUES (?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
    ON CONFLICT(customer_id) DO UPDATE SET tag_id = excluded.tag_id, tag_nome = excluded.tag_nome, meta_nome = excluded.meta_nome, pronto = excluded.pronto, atualizado = CURRENT_TIMESTAMP`,
    [cid, tagId, tagNome, metaNome, pronto ? 1 : 0]);
}

async function lerAcoesEMetas(acc: any): Promise<{ acoes: AcaoConv[]; metas: MetaConv[] }> {
  const [lista, rows] = await Promise.all([
    listConversionActions(acc),
    gaqlForAccount(acc, "SELECT custom_conversion_goal.resource_name, custom_conversion_goal.name, custom_conversion_goal.conversion_actions FROM custom_conversion_goal WHERE custom_conversion_goal.status = 'ENABLED'"),
  ]);
  const acoes = lista.map((a) => ({ id: String(a.id), name: String(a.name), type: String(a.type), category: String(a.category), status: String(a.status) }));
  const metas = (rows as any[]).map((r) => r.customConversionGoal).map((g) => ({ rn: String(g.resourceName), nome: String(g.name), acoes: (g.conversionActions || []).map(String) }));
  return { acoes, metas };
}

export type SituacaoTagNativa = { pronto: boolean; tagId: string | null; tagNome: string | null; metaNome: string | null };

/** Só lê (2 consultas ao Google) e guarda o resultado. */
export async function lerTagNativa(acc: any): Promise<SituacaoTagNativa> {
  const { acoes, metas } = await lerAcoesEMetas(acc);
  const s = situacaoTagNativa(String(acc.customerId), acoes, metas);
  const r = { pronto: s.pronto, tagId: s.tag?.id || null, tagNome: s.tag?.name || null, metaNome: s.meta?.nome || null };
  await gravar(String(acc.customerId), r.tagId, r.tagNome, r.metaNome, r.pronto).catch(() => {});
  return r;
}

export type ResultadoTagNativa = { id: string; nome: string; criada: boolean; meta: { nome: string; criada: boolean }; campanhas: number; desmarcadas: number; motivo: string };

/**
 * Garante tag nativa + META COMPRA, liga as campanhas ATIVAS da conta a ela e desmarca as metas padrão de compra.
 * Uma chamada atômica (tudo ou nada), conferida antes com validateOnly. Não mexe em nenhuma ação existente.
 */
export async function garantirTagNativa(acc: any): Promise<ResultadoTagNativa> {
  const cid = String(acc.customerId);
  const [{ acoes, metas }, camps, padrao, cliente] = await Promise.all([
    lerAcoesEMetas(acc),
    gaqlForAccount(acc, "SELECT campaign.id, conversion_goal_campaign_config.goal_config_level, conversion_goal_campaign_config.custom_conversion_goal FROM conversion_goal_campaign_config WHERE campaign.status = 'ENABLED'"),
    gaqlForAccount(acc, "SELECT customer_conversion_goal.resource_name, customer_conversion_goal.biddable FROM customer_conversion_goal WHERE customer_conversion_goal.category = 'PURCHASE'"),
    gaqlForAccount(acc, 'SELECT customer.descriptive_name FROM customer LIMIT 1').catch(() => [] as any[]),
  ]);
  const campanhas = (camps as any[]).map((r) => ({ id: String(r.campaign.id), meta: r.conversionGoalCampaignConfig?.goalConfigLevel === 'CAMPAIGN' ? (r.conversionGoalCampaignConfig?.customConversionGoal || null) : null }));
  const padraoBiddable = (padrao as any[]).map((r) => r.customerConversionGoal).filter((g) => g?.biddable).map((g) => String(g.resourceName));
  const p = montarOpsTagNativa({ cid, acoes, metas, campanhas, padraoBiddable, pf: pfDoNome(String(acc.label || ''), String((cliente as any[])[0]?.customer?.descriptiveName || '')) });
  let id = p.rnTag.split('/').pop() || '';
  if (p.ops.length) {
    await mutateGoogleAds(acc, p.ops, { validateOnly: true });
    const resp = await mutateGoogleAds(acc, p.ops);
    if (p.criaTag) id = String(resp?.mutateOperationResponses?.find((o: any) => o?.conversionActionResult)?.conversionActionResult?.resourceName || '').split('/').pop() || '';
  }
  if (!/^\d+$/.test(id)) throw new Error('O Google não devolveu o ID da tag nativa.');
  await gravar(cid, id, p.nomeTag, p.nomeMeta, true).catch(() => {});
  const partes = [
    p.criaTag ? `tag nativa "${p.nomeTag}" criada` : `tag nativa "${p.nomeTag}" reaproveitada`,
    p.criaMeta ? `meta "${p.nomeMeta}" criada` : `meta "${p.nomeMeta}" reaproveitada`,
    p.campanhas.length ? `${p.campanhas.length} campanha(s) ativa(s) passaram a usar a meta` : '',
    p.desmarcadas ? `${p.desmarcadas} meta(s) padrão de compra desmarcada(s)` : '',
  ].filter(Boolean);
  return { id, nome: p.nomeTag, criada: p.criaTag, meta: { nome: p.nomeMeta, criada: p.criaMeta }, campanhas: p.campanhas.length, desmarcadas: p.desmarcadas, motivo: partes.join('; ') + '.' };
}

/**
 * Situação guardada de cada conta (true = tem tag nativa + META COMPRA; false = não tem; ausente = nunca lida).
 * lerFaltando > 0: lê no Google, na hora, até N contas nunca lidas (cada uma tentada no máximo 1x a cada 30 min).
 */
const tentou = new Map<string, number>();
export async function estadoTagNativa(contas: any[], opts: { lerFaltando?: number } = {}): Promise<Map<string, boolean>> {
  await garantirTabela().catch(() => {});
  const rows = await d1Query('SELECT customer_id, pronto FROM upfiy_tag_nativa').catch(() => [] as any[]);
  const mapa = new Map(rows.map((r) => [String(r.customer_id), Number(r.pronto) === 1]));
  const faltam = contas.filter((a) => !mapa.has(String(a.customerId)) && Date.now() - (tentou.get(String(a.customerId)) || 0) > 30 * 60_000).slice(0, opts.lerFaltando || 0);
  await Promise.all(faltam.map(async (a) => {
    tentou.set(String(a.customerId), Date.now());
    try { mapa.set(String(a.customerId), (await lerTagNativa(a)).pronto); } catch { /* conta sem acesso: fica sem leitura */ }
  }));
  return mapa;
}
