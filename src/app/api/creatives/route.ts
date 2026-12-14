import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/supabase';
import { d1Query } from '@/lib/d1';
import { getCreativeRanking } from '@/lib/creatives';
import { periodFromRange } from '../vturb/_range';
import { lerPeriodo } from '@/lib/periodo';
import { lerProduto } from '@/lib/produtos';
import { criarResolvedorDeProduto } from '@/lib/google-ads-d1';

const cache = new Map<string, { at: number; data: any }>();

// GET /api/creatives?range=7d — ranking por venda real + variações em teste.
// Cada criativo traz a série diária (dias) do período + 10 dias antes de hoje: a tela tira dela hoje × ontem × 7 dias e o selo "cansando".
export async function GET(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const sp = new URL(request.url).searchParams;
  const { startDate, endDate, days } = lerPeriodo(sp, 7);
  const produto = lerProduto(sp);
  try {
    const key = `${startDate}:${endDate}`;
    let ranking = cache.get(key);
    if (!ranking || Date.now() - ranking.at > 30 * 60_000) {
      ranking = { at: Date.now(), data: await getCreativeRanking(startDate, endDate, { comDias: true }) };
      cache.set(key, ranking);
    }
    // Variações: vendas do anúncio de teste desde que foi cadastrado.
    const ideas = await d1Query(
      `SELECT i.*, (SELECT COUNT(*) FROM purchases p WHERE p.event_name = 'purchase' AND i.test_ad_id IS NOT NULL
                      AND (p.utm_content = i.test_ad_id OR p.utm_content LIKE i.test_ad_id || '::%')) AS test_sales,
              (SELECT COALESCE(SUM(__BRL_P__), 0) FROM purchases p WHERE p.event_name = 'purchase' AND i.test_ad_id IS NOT NULL
                      AND (p.utm_content = i.test_ad_id OR p.utm_content LIKE i.test_ad_id || '::%')) AS test_revenue
       FROM upfiy_creative_ideas i ORDER BY i.created_at DESC LIMIT 300`
    );
    // Filtro por produto: o criativo é do produto se VENDEU o produto, ou se roda numa
    // campanha ligada a ele (criativo novo, que ainda não vendeu, também aparece).
    let dados = ranking.data;
    if (produto) {
      const { settings } = await criarResolvedorDeProduto();
      const campanhas = new Set([...settings.entries()].filter(([, s]) => s.product_name === produto).map(([k]) => k.split(':')[1]));
      dados = { ...dados, creatives: dados.creatives.filter((c: any) => (c.products || []).includes(produto) || (c.campaignIds || []).some((id: string) => campanhas.has(id))) };
    }
    return NextResponse.json({ ...dados, ideas, period: { startDate, endDate, days }, hoje: new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 10), product: produto });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
