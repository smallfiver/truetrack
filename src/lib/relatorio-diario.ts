import { subDays, format, parseISO } from 'date-fns';
import { d1Query } from '@/lib/d1';
import { lerPeriodo } from '@/lib/periodo';
import { carregarVendas, limitesBrt } from '@/lib/vendas-unificadas';
import { icsPorDia } from '@/lib/ics-dia';
import { impostoSobreVendaPct } from '@/lib/taxas-plataforma';
import { gastoTikTokPorDia } from '@/lib/tiktok-leitura';
import { CONTAS_HISTORICO_SQL, criarResolvedorDeProduto, listContasComHistorico } from '@/lib/google-ads-d1';

// "Relatórios" no formato da UTMify (09/11/2026): uma linha por dia (Brasília) com o que a tabela de lá mostra.
// Vendas = itens aprovados e faturamento bruto das vendas (mesma regra do Resumo). Faturamento líquido = bruto − taxa da plataforma
// (comissão do aviso, lib/taxas-plataforma) − imposto sobre a venda. Gasto = Google (upfiy_campaign_daily) + TikTok + despesa "Anúncios".
// Despesas = upfiy_expenses (avulsa no dia; recorrente = valor/30 por dia, como na tela Dinheiro).
// Filtro de conta: só o gasto da conta e as vendas que vieram das campanhas dela; despesas e checkouts ficam null (N/A),
// porque não têm conta. Filtro de produto: despesa geral não é rateada (null), igual à tela Dinheiro.
const ehAnuncio = (c: string) => /^an[uú]ncio/i.test(c);

type Dia = { data: string; vendas: number; bruto: number; taxa: number; gastos: number; despesas: number | null; checkouts: number | null; cliques: number; impressoes: number };

/** Relatório diário (Brasília) do período em `sp` (range/from/to, product_id, conta). */
export async function relatorioDiario(sp: URLSearchParams) {
  const produto = sp.get('product_id') || null;
  const conta = (sp.get('conta') || '').replace(/\D/g, '');
  const { startDate, endDate, days } = lerPeriodo(sp, 7);
  const { desdeUtc, ateUtc } = limitesBrt(startDate, endDate);

  const impostoPct = await impostoSobreVendaPct();
  // TikTok não tem conta do Google: com filtro de conta fica fora.
  const tiktok = conta ? {} : await gastoTikTokPorDia(produto, startDate, endDate).catch(() => ({} as Record<string, number>));
  const contasP = listContasComHistorico();
  const [vendas, gasto, ics, despesas, contas, resolvedor] = await Promise.all([
    carregarVendas(desdeUtc, ateUtc, { produto }),
    d1Query(
      `SELECT customer_id, campaign_id, date, cost, clicks, impressions FROM upfiy_campaign_daily
       WHERE date BETWEEN ? AND ? AND customer_id IN (${CONTAS_HISTORICO_SQL})`,
      [startDate, endDate]
    ),
    conta ? Promise.resolve([] as any[]) : icsPorDia(desdeUtc, ateUtc, startDate, endDate, produto).catch(() => [] as any[]),
    produto || conta ? Promise.resolve([] as any[]) : d1Query("SELECT type, category, value, date FROM upfiy_expenses WHERE type = 'recorrente' OR date BETWEEN ? AND ?", [startDate, endDate]),
    contasP,
    produto ? contasP.then((c) => criarResolvedorDeProduto(c)) : Promise.resolve(null),
  ]);

  const byDay = new Map<string, Dia>();
  for (let i = 0; i < days; i++) {
    const data = format(subDays(parseISO(endDate), days - 1 - i), 'yyyy-MM-dd');
    byDay.set(data, { data, vendas: 0, bruto: 0, taxa: 0, gastos: 0, despesas: produto || conta ? null : 0, checkouts: conta ? null : 0, cliques: 0, impressoes: 0 });
  }

  // Gasto da conta (e do produto, pela regra única de campanha → produto). As campanhas da conta filtram as vendas.
  const campanhasDaConta = new Set<string>();
  for (const r of gasto) {
    if (conta && String(r.customer_id).replace(/\D/g, '') !== conta) continue;
    if (produto && resolvedor!.produtoDe(String(r.customer_id), String(r.campaign_id)) !== produto) continue;
    campanhasDaConta.add(String(r.campaign_id));
    const d = byDay.get(String(r.date));
    if (!d) continue;
    d.gastos += Number(r.cost) || 0;
    d.cliques += Number(r.clicks) || 0;
    d.impressoes += Number(r.impressions) || 0;
  }
  const daConta = (campanha: unknown) => !conta || campanhasDaConta.has(String(campanha || ''));
  for (const [dia, v] of Object.entries(tiktok)) { const d = byDay.get(dia); if (d) d.gastos += v; }

  for (const v of vendas) {
    const d = byDay.get(v.dia);
    if (!d || !daConta(v.campanha)) continue;
    d.vendas += v.qtdItens; // itens aprovados (bump/upsell contam), como a UTMify
    d.bruto += v.receita;
    d.taxa += v.receita - v.liquido + (v.receita * impostoPct) / 100; // taxa real do aviso (mesma conta do Resumo) + imposto
  }
  for (const r of ics) { const d = byDay.get(String(r.dia)); if (d && d.checkouts != null) d.checkouts = Number(r.n) || 0; }
  for (const e of despesas) {
    const valor = Number(e.value) || 0;
    const alvo = e.type === 'recorrente' ? [...byDay.values()] : [byDay.get(String(e.date))].filter(Boolean) as Dia[];
    for (const d of alvo) {
      const v = e.type === 'recorrente' ? valor / 30 : valor;
      if (ehAnuncio(String(e.category || ''))) d.gastos += v; // "Anúncios" = gasto de conta não conectada: soma no gasto
      else d.despesas = (d.despesas ?? 0) + v;
    }
  }

  const listaContas = contas.map((c) => ({ id: String(c.customerId).replace(/\D/g, ''), nome: c.label || String(c.customerId) }))
    .sort((a, b) => a.nome.localeCompare(b.nome));
  return { dias: [...byDay.values()], contas: listaContas };
}
