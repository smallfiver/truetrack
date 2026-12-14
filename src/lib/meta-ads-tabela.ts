// Contas da tabela do Meta no desenho da UTMify (tela /dashboard/meta-ads). Sem import: o autoteste
// (scripts/teste-meta-tabela.ts) carrega este arquivo direto no Node.

export type Base = { spend: number; revenue: number; sales: number; clicks: number; impressions: number; conversions: number };
export type Derivadas = {
  cpa: number | null; lucro: number; roas: number | null; roi: number | null; margem: number | null;
  ctr: number | null; cpc: number | null; cpm: number | null;
};

/** Métricas calculadas. ROI e Margem como na tela do Google: (faturamento − gasto) ÷ gasto e ÷ faturamento, em %. */
export function derivar(b: Base): Derivadas {
  const g = b.spend;
  const lucro = b.revenue - g;
  return {
    cpa: b.sales > 0 ? g / b.sales : null,
    lucro,
    roas: g > 0 ? b.revenue / g : null,
    roi: g > 0 ? (lucro / g) * 100 : null,
    margem: b.revenue > 0 ? (lucro / b.revenue) * 100 : null,
    ctr: b.impressions > 0 ? (b.clicks / b.impressions) * 100 : null,
    cpc: b.clicks > 0 ? g / b.clicks : null,
    cpm: b.impressions > 0 ? (g / b.impressions) * 1000 : null,
  };
}

const ZERO: Base = { spend: 0, revenue: 0, sales: 0, clicks: 0, impressions: 0, conversions: 0 };

/** Soma as linhas (linha de TOTAIS). */
export function somar(linhas: Base[]): Base {
  return linhas.reduce<Base>((a, l) => ({
    spend: a.spend + l.spend, revenue: a.revenue + l.revenue, sales: a.sales + l.sales,
    clicks: a.clicks + l.clicks, impressions: a.impressions + l.impressions, conversions: a.conversions + l.conversions,
  }), ZERO);
}

/** Soma por chave (aba Contas = soma das campanhas de cada conta). Conta sem campanha não aparece aqui. */
export function somarPor<T extends Base>(linhas: T[], chave: (l: T) => string): Map<string, Base & { n: number }> {
  const m = new Map<string, Base & { n: number }>();
  for (const l of linhas) {
    const k = chave(l);
    const a = m.get(k);
    m.set(k, { ...somar(a ? [a, l] : [l]), n: (a?.n ?? 0) + 1 });
  }
  return m;
}
