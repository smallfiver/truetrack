import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/supabase';
import { d1Query } from '@/lib/d1';
import { lerPeriodo } from '@/lib/periodo';
import { metricasCampanhas } from '@/lib/metricas-campanhas';
import { taxasDasPlataformas, sqlFracaoDaTaxa } from '@/lib/taxas-plataforma';

// "Relatório de UTMs" no formato da UTMify (07/11/2026): vendas aprovadas agrupadas pela UTM escolhida.
// Gasto, cliques e impressões só existem por campanha do Google: aparecem quando agrupa por utm_campaign
// (o valor da UTM é o ID da campanha). Nos outros agrupamentos ficam null (a tela mostra N/A, como a UTMify).
const AGRUPAR = ['utm_campaign', 'utm_medium', 'utm_content', 'utm_source', 'utm_term'] as const;
type Agrupar = (typeof AGRUPAR)[number];
type Camp = { google_campaign_id: string; customer_id: string; account_name: string; name: string; spend: number; clicks: number; impressions: number; checkouts?: number };

export async function GET(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const sp = new URL(request.url).searchParams;
  const agrupar = (AGRUPAR as readonly string[]).includes(sp.get('agrupar') || '') ? (sp.get('agrupar') as Agrupar) : 'utm_campaign';
  const conta = (sp.get('conta') || '').replace(/\D/g, '');
  const produto = sp.get('product_id') || null;
  const { desdeUtc, ateUtc } = lerPeriodo(sp, 30);

  try {
    // Faturamento = líquido (comissão do aviso), como o Relatório de UTMs da UTMify; mesma conta do Resumo.
    const fracao = sqlFracaoDaTaxa(await taxasDasPlataformas());
    const [vendas, camp] = await Promise.all([
      d1Query(
        `SELECT transaction_id, product_name, utm_campaign, ${agrupar} AS chave, __BRL__ * (1 - ${fracao}) AS valor
         FROM purchases WHERE event_name = 'purchase' AND created_at BETWEEN ? AND ?${produto ? ' AND product_name = ?' : ''}`,
        produto ? [desdeUtc, ateUtc, produto] : [desdeUtc, ateUtc]
      ),
      metricasCampanhas(sp, 30, { funil: true }),
    ]);

    // Campanhas do Google pelo ID (= utm_campaign). Filtro de conta: só as campanhas dela e as vendas que vieram delas.
    const todas = camp.campaigns as unknown as Camp[];
    const campanhas = todas.filter((c) => !conta || String(c.customer_id).replace(/\D/g, '') === conta);
    const porId = new Map(campanhas.map((c) => [String(c.google_campaign_id), c]));
    const contas = [...new Map(todas.map((c) => [String(c.customer_id), String(c.account_name)])).entries()]
      .map(([id, nome]) => ({ id, nome })).sort((a, b) => a.nome.localeCompare(b.nome));

    const linhas = new Map<string, { vendas: number; faturamento: number }>();
    const vistos = new Set<string>(); // a mesma venda pode chegar 2x (webhook repetido)
    for (const v of vendas) {
      const id = v.transaction_id ? `${v.transaction_id}|${v.product_name}` : null;
      if (id) { if (vistos.has(id)) continue; vistos.add(id); }
      if (conta && !porId.has(String(v.utm_campaign || ''))) continue;
      const k = String(v.chave || '') || '(vazio)';
      const cur = linhas.get(k) || { vendas: 0, faturamento: 0 };
      cur.vendas += 1; cur.faturamento += Number(v.valor) || 0;
      linhas.set(k, cur);
    }
    // Por campanha, também entram as que gastaram e não venderam (a UTMify lista com 0 vendas).
    if (agrupar === 'utm_campaign') {
      for (const c of campanhas) if (c.spend > 0 && !linhas.has(String(c.google_campaign_id))) linhas.set(String(c.google_campaign_id), { vendas: 0, faturamento: 0 });
    }

    const resultado = [...linhas.entries()].map(([utm, l]) => {
      const c = agrupar === 'utm_campaign' ? porId.get(utm) : undefined;
      return {
        utm, nome: c ? String(c.name) : null, vendas: l.vendas, faturamento: l.faturamento,
        gastos: c ? Number(c.spend) || 0 : null, cliques: c ? Number(c.clicks) || 0 : null,
        impressoes: c ? Number(c.impressions) || 0 : null, checkouts: c ? Number(c.checkouts) || 0 : null,
      };
    }).sort((a, b) => b.faturamento - a.faturamento || (b.gastos ?? 0) - (a.gastos ?? 0));
    return NextResponse.json({ agrupar, linhas: resultado, contas });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : String(err) }, { status: 500 });
  }
}
