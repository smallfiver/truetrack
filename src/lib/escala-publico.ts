import { criarResolvedorDeProduto, gaqlForAccount, listLiveAccounts } from '@/lib/google-ads-d1';

// QUEM COMPRA, por oferta: gênero, faixa de idade e aparelho, com as conversões que o Google atribuiu a cada grupo.
// Consulta ao vivo (cache na rota). Campanhas que não expõem público (ex.: algumas Demand Gen) simplesmente não aparecem aqui.
export type LinhaPublico = { key: string; label: string; gasto: number; conv: number; valor: number; impr: number };
export type PublicoProduto = { produto: string; genero: LinhaPublico[]; idade: LinhaPublico[]; aparelho: LinhaPublico[] };
export type PublicoResposta = { desde: string; ate: string; produtos: PublicoProduto[]; erros: string[] };

const GENERO: Record<string, string> = { MALE: 'Homem', FEMALE: 'Mulher', UNDETERMINED: 'Não identificado' };
const IDADE: Record<string, string> = {
  AGE_RANGE_18_24: '18–24', AGE_RANGE_25_34: '25–34', AGE_RANGE_35_44: '35–44', AGE_RANGE_45_54: '45–54',
  AGE_RANGE_55_64: '55–64', AGE_RANGE_65_UP: '65+', AGE_RANGE_UNDETERMINED: 'Não identificada',
};
const APARELHO: Record<string, string> = { MOBILE: 'Celular', DESKTOP: 'Computador', TABLET: 'Tablet', CONNECTED_TV: 'TV', OTHER: 'Outro' };
const DATA = /^\d{4}-\d{2}-\d{2}$/;

export async function analisarPublico(opts: { produto?: string | null; desde: string; ate: string }): Promise<PublicoResposta> {
  if (!DATA.test(opts.desde) || !DATA.test(opts.ate)) throw new Error('Data inválida.');
  const W = `segments.date BETWEEN '${opts.desde}' AND '${opts.ate}'`;
  const M = 'metrics.cost_micros, metrics.conversions, metrics.conversions_value, metrics.impressions';
  const [{ produtoDe }, contas] = await Promise.all([criarResolvedorDeProduto(), listLiveAccounts()]);
  const por = new Map<string, { genero: Map<string, LinhaPublico>; idade: Map<string, LinhaPublico>; aparelho: Map<string, LinhaPublico> }>();
  const erros: string[] = [];

  const somar = (prod: string, dim: 'genero' | 'idade' | 'aparelho', key: string, label: string, m: any) => {
    const p = por.get(prod) || { genero: new Map(), idade: new Map(), aparelho: new Map() };
    por.set(prod, p);
    const l = p[dim].get(key) || { key, label, gasto: 0, conv: 0, valor: 0, impr: 0 };
    l.gasto += Number(m?.costMicros || 0) / 1_000_000;
    l.conv += Number(m?.conversions || 0);
    l.valor += Number(m?.conversionsValue || 0);
    l.impr += Number(m?.impressions || 0);
    p[dim].set(key, l);
  };

  await Promise.all(contas.map(async (acc: any) => {
    try {
      const run = (q: string) => gaqlForAccount(acc, q);
      const [gd, ag, dv] = await Promise.all([
        run(`SELECT campaign.id, ad_group_criterion.gender.type, ${M} FROM gender_view WHERE ${W}`),
        run(`SELECT campaign.id, ad_group_criterion.age_range.type, ${M} FROM age_range_view WHERE ${W}`),
        run(`SELECT campaign.id, segments.device, ${M} FROM campaign WHERE ${W}`),
      ]);
      const prodDe = (r: any) => {
        const p = produtoDe(String(acc.customerId), String(r.campaign?.id));
        return p && (!opts.produto || p === opts.produto) ? p : null;
      };
      for (const r of gd) { const p = prodDe(r), t = r.adGroupCriterion?.gender?.type; if (p && t) somar(p, 'genero', t, GENERO[t] || t, r.metrics); }
      for (const r of ag) { const p = prodDe(r), t = r.adGroupCriterion?.ageRange?.type; if (p && t) somar(p, 'idade', t, IDADE[t] || t, r.metrics); }
      for (const r of dv) { const p = prodDe(r), t = r.segments?.device; if (p && t) somar(p, 'aparelho', t, APARELHO[t] || t, r.metrics); }
    } catch (e: any) {
      erros.push(`${acc.label}: ${e?.message || e}`);
    }
  }));

  const lista = (m: Map<string, LinhaPublico>) => [...m.values()].filter((l) => l.gasto > 0 || l.conv > 0);
  const produtos: PublicoProduto[] = [...por.entries()].map(([produto, p]) => ({
    produto,
    genero: lista(p.genero).sort((a, b) => b.conv - a.conv || b.gasto - a.gasto),
    idade: lista(p.idade).sort((a, b) => a.label.localeCompare(b.label)),
    aparelho: lista(p.aparelho).sort((a, b) => b.conv - a.conv || b.gasto - a.gasto),
  }));
  return { desde: opts.desde, ate: opts.ate, produtos, erros };
}
