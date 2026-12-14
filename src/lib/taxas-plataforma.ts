import { d1Query } from '@/lib/d1';
import { cacheOuBusca } from '@/lib/cache';

/**
 * Taxa que cada plataforma de pagamento cobra por venda aprovada, em % (kv_config FIN_FEE_<plataforma>, a mesma
 * configuração da tela Dinheiro). Só entra plataforma CONFIGURADA: sem configuração a taxa é 0 e a tela avisa,
 * em vez de chutar. Ex.: Kirvano = 4 (lido da conta em 11/10/2026: 4% sem tarifa fixa).
 *
 * A taxa incide sobre a venda aprovada. Reembolso e chargeback NÃO devolvem a taxa aqui: a plataforma tem regra
 * própria para isso e o painel não a conhece, então o lucro fica do lado seguro (não infla).
 */
export async function taxasDasPlataformas(): Promise<Record<string, number>> {
  return cacheOuBusca('taxas-plataforma', 60_000, async () => {
    const rows = await d1Query("SELECT key, value FROM kv_config WHERE key LIKE 'FIN_FEE_%'");
    const out: Record<string, number> = {};
    for (const r of rows) {
      const plataforma = String(r.key).replace('FIN_FEE_', '').toLowerCase().replace(/[^a-z0-9_-]/g, '');
      const pct = Number(r.value);
      if (plataforma && Number.isFinite(pct) && pct > 0 && pct <= 50) out[plataforma] = pct;
    }
    return out;
  });
}

/**
 * Imposto/taxa extra cadastrado na tela Dinheiro (upfiy_tax_configs ativo) que incide sobre a VENDA, em %
 * (ex.: "Imposto" 6). Os de base "gasto" ficam de fora: não dependem da venda. Soma quando há mais de um.
 */
export async function impostoSobreVendaPct(): Promise<number> {
  return cacheOuBusca('imposto-sobre-venda', 60_000, async () => {
    const rows = await d1Query("SELECT rate FROM upfiy_tax_configs WHERE is_active = 1 AND COALESCE(calculation_base, 'revenue') != 'spending'");
    const pct = rows.reduce((a, r) => a + (Number(r.rate) || 0), 0);
    return pct > 0 && pct <= 50 ? pct : 0;
  });
}

/** Fração da venda que vai para taxa da plataforma + imposto, pronta para o __TAXA__ do SQL do Resumo e da projeção. */
export async function sqlFracaoTaxaEImposto(taxas: Record<string, number>): Promise<{ sql: string; impostoPct: number }> {
  const impostoPct = await impostoSobreVendaPct();
  const base = sqlFracaoDaTaxa(taxas);
  return { sql: impostoPct > 0 ? `(${base} + ${(impostoPct / 100).toFixed(6)})` : base, impostoPct };
}

/**
 * Comissão do PRODUTOR que a PerfectPay manda no aviso (o Worker não grava na coluna `commission`): soma de
 * `commission[].commission_amount` das entradas com affiliation_type_enum = 1. A outra entrada é a tarifa da PerfectPay.
 * Mesma moeda de `value`. Conferido em 09/11/2026: venda US$ 28,42 → produtor US$ 23,10 + PerfectPay US$ 3,75.
 */
export const SQL_COMISSAO_PERFECTPAY = `(SELECT SUM(json_extract(c.value, '$.commission_amount')) FROM json_each(raw_payload, '$.commission') c
  WHERE json_extract(c.value, '$.affiliation_type_enum') = 1)`;

/**
 * Pedaço de SQL com a fração da venda que NÃO fica com a gente (taxa da plataforma), por linha de `purchases`.
 * Igual à UTMify, o faturamento líquido é o que a plataforma diz que é nosso (comissão do aviso):
 *   1º coluna `commission` (a Kirvano grava: valor × 0,96);  2º comissão do produtor no aviso da PerfectPay;
 *   senão a taxa configurada por plataforma (kv FIN_FEE_<plataforma>, ex.: kirvano 4), senão 0.
 * Assim bruto − taxa = comissão em reais = o "faturamento" da UTMify, em todas as telas que usam esta conta.
 * Os valores da taxa configurada vêm de taxasDasPlataformas (números conferidos, nomes só letras/números): podem ir no SQL.
 */
export function sqlFracaoDaTaxa(taxas: Record<string, number>): string {
  const casos = Object.entries(taxas).map(([p, pct]) => `WHEN '${p}' THEN ${(pct / 100).toFixed(6)}`);
  const configurada = casos.length ? `(CASE lower(COALESCE(platform, '')) ${casos.join(' ')} ELSE 0 END)` : '0';
  return `(CASE WHEN commission > 0 AND commission <= value THEN 1.0 - commission * 1.0 / value
    WHEN lower(COALESCE(platform, '')) = 'perfectpay' AND value > 0 AND ${SQL_COMISSAO_PERFECTPAY} BETWEEN 0.000001 AND value
      THEN 1.0 - ${SQL_COMISSAO_PERFECTPAY} * 1.0 / value
    ELSE ${configurada} END)`;
}
