/**
 * Regras (puras, sem Google nem banco) da TAG NATIVA de compra da conta — decisão do dono em 16/11/2026:
 * "NÃO QUERO QUE CRIE MAIS TAG DO TRUETRACK, SÓ TAG NATIVA".
 *  1) ação WEBPAGE / PURCHASE "PFxxx-NATIVE" (reaproveita a nativa de compra com "NATIVE" ou "AUTO" no nome; senão cria primária, ONE_PER_CLICK);
 *  2) meta personalizada "META COMPRA" só com essa ação (reaproveita se já existir uma com EXATAMENTE essa ação);
 *  3) campanhas ativas da conta usam essa meta (goal_config_level CAMPAIGN);
 *  4) metas padrão de compra da conta desmarcadas (customer_conversion_goal PURCHASE → biddable false): fica só a personalizada.
 * Mesma lógica de .claude/scripts/tags-de-conversao.ts (função criar), testada na API em 16/11. Nunca cria nem altera a "TAG TrueTrack".
 */
export const NOME_META_COMPRA = 'META COMPRA';

export type AcaoConv = { id: string; name: string; type: string; category: string; status: string };
export type MetaConv = { rn: string; nome: string; acoes: string[] };
export type CampanhaMeta = { id: string; meta: string | null };

/** Ações do tracking (TAG TrueTrack e nomes antigos): nunca contam como tag nativa. */
export const ehTagDoTracking = (nome: string) => /tag\s*(truetrack|upfiy)|tracking\s*crm/i.test(nome);
export const rnAcao = (cid: string, id: string) => `customers/${cid}/conversionActions/${id}`;
export const nativasDeCompra = (acoes: AcaoConv[]) =>
  acoes.filter((a) => a.category === 'PURCHASE' && a.type === 'WEBPAGE' && a.status === 'ENABLED' && !ehTagDoTracking(a.name));
/** Número PF da conta, tirado do rótulo / nome no Google ("C1-PF100" → "432"). */
export const pfDoNome = (...textos: string[]) => (textos.join(' ').match(/PF[-\s]?0*(\d+)/i) || [])[1] || null;

/** A conta está pronta quando tem uma tag nativa de compra E uma meta personalizada só com ela. */
export function situacaoTagNativa(cid: string, acoes: AcaoConv[], metas: MetaConv[]): { tag: AcaoConv | null; meta: MetaConv | null; pronto: boolean } {
  const nativas = nativasDeCompra(acoes);
  for (const t of nativas) {
    const m = metas.find((x) => x.acoes.length === 1 && x.acoes[0] === rnAcao(cid, t.id));
    if (m) return { tag: t, meta: m, pronto: true };
  }
  return { tag: nativas.find((t) => /auto|native/i.test(t.name)) || null, meta: null, pronto: false };
}

export type PlanoTagNativa = {
  ops: any[]; nomeTag: string; nomeMeta: string; rnTag: string; rnMeta: string;
  criaTag: boolean; criaMeta: boolean; campanhas: string[]; desmarcadas: number;
};

/** Monta as operações do googleAds:mutate (atômico). Sem PF no nome e sem tag NATIVE/AUTO para reaproveitar: erro (não inventa nome). */
export function montarOpsTagNativa(p: { cid: string; acoes: AcaoConv[]; metas: MetaConv[]; campanhas: CampanhaMeta[]; padraoBiddable: string[]; pf: string | null }): PlanoTagNativa {
  const { cid } = p;
  const s = situacaoTagNativa(cid, p.acoes, p.metas);
  if (!s.tag && !p.pf) throw new Error('Não achei o número PF no nome da conta para criar a tag nativa "PFxxx-NATIVE". Ponha o PF no rótulo da conta.');
  const nomeTag = s.tag ? s.tag.name : `PF${p.pf}-NATIVE`;
  const rnTag = s.tag ? rnAcao(cid, s.tag.id) : `customers/${cid}/conversionActions/-1`;
  let nomeMeta = s.meta?.nome || NOME_META_COMPRA;
  if (!s.meta) {
    const usados = new Set(p.metas.map((m) => m.nome.trim().toUpperCase()));
    if (usados.has(nomeMeta)) nomeMeta = `${NOME_META_COMPRA} ${nomeTag}`; // nome de meta é único na conta
    for (let k = 2; usados.has(nomeMeta.toUpperCase()); k++) nomeMeta = `${NOME_META_COMPRA} ${nomeTag} ${k}`;
  }
  const rnMeta = s.meta ? s.meta.rn : `customers/${cid}/customConversionGoals/-2`;
  const ops: any[] = [];
  if (!s.tag) ops.push({ conversionActionOperation: { create: { resourceName: rnTag, name: nomeTag, category: 'PURCHASE', type: 'WEBPAGE', status: 'ENABLED', primaryForGoal: true, countingType: 'ONE_PER_CLICK', valueSettings: { defaultValue: 0, alwaysUseDefaultValue: false } } } });
  if (!s.meta) ops.push({ customConversionGoalOperation: { create: { resourceName: rnMeta, name: nomeMeta, conversionActions: [rnTag], status: 'ENABLED' } } });
  const campanhas = p.campanhas.filter((k) => k.meta !== rnMeta).map((k) => k.id);
  for (const id of campanhas) ops.push({ conversionGoalCampaignConfigOperation: { update: { resourceName: `customers/${cid}/conversionGoalCampaignConfigs/${id}`, goalConfigLevel: 'CAMPAIGN', customConversionGoal: rnMeta }, updateMask: 'goal_config_level,custom_conversion_goal' } });
  for (const rn of p.padraoBiddable) ops.push({ customerConversionGoalOperation: { update: { resourceName: rn, biddable: false }, updateMask: 'biddable' } });
  return { ops, nomeTag, nomeMeta, rnTag, rnMeta, criaTag: !s.tag, criaMeta: !s.meta, campanhas, desmarcadas: p.padraoBiddable.length };
}
