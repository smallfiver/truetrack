import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/supabase';
import { metricasCampanhas } from '@/lib/metricas-campanhas';

// QUEM ESTÁ SUGANDO O ROI — ranking do pior pro melhor, por campanha e por oferta.
// Mesma conta de Campanhas Inteligentes (lib/metricas-campanhas.ts): gasto da cópia local do
// Google Ads × receita REAL que chegou com o número da campanha (utm_campaign), em BRL.
//
// Totais só com a receita COBERTA por campanha (a que dá pra ligar a um anúncio). Dividir a
// receita inteira do produto pelo gasto inflava o ROAS e escondia quem está perdendo.
//
// Impacto de cada linha: "ROAS geral sem ela" = (R − r) ÷ (G − g) e quanto de lucro ela tira.
const GASTO_MIN = 50; // abaixo disso é cedo pra julgar (mesmo espírito do "sem_dados")

type Linha = {
  id: string; nome: string; detalhe: string; gasto: number; receita: number; lucro: number; roas: number;
  roas_sem: number | null; parte_prejuizo: number; veredito?: string; porque?: string; pode_pausar?: boolean; campanhas?: number;
};

export async function GET(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const sp = new URL(request.url).searchParams; // sem período na URL: últimos 7 dias

  try {
    const { campaigns, period } = await metricasCampanhas(sp, 7);
    const G = campaigns.reduce((a, c) => a + c.spend, 0);
    const R = campaigns.reduce((a, c) => a + c.revenue, 0);
    const roasAtual = G > 0 ? R / G : 0;
    const roasSem = (r: number, g: number) => (G - g > 0 ? (R - r) / (G - g) : null);

    // Campanhas que dão prejuízo e já gastaram o bastante pra julgar.
    const perdendo = campaigns.filter((c) => c.spend >= GASTO_MIN && c.profit < 0 && c.veredito !== 'sem_dados');
    const prejuizoTotal = perdendo.reduce((a, c) => a - c.profit, 0);

    const piores_campanhas: Linha[] = perdendo
      .sort((a, b) => a.profit - b.profit)
      .slice(0, 15)
      .map((c) => ({
        id: c.id, nome: c.name, detalhe: `${c.account_name}${c.product_id ? ` · ${c.product_id}` : ''}`,
        gasto: c.spend, receita: c.revenue, lucro: c.profit, roas: c.roas,
        roas_sem: roasSem(c.revenue, c.spend),
        parte_prejuizo: prejuizoTotal > 0 ? (-c.profit / prejuizoTotal) * 100 : 0,
        veredito: c.veredito, porque: c.porque,
        pode_pausar: c.status === 'ENABLED' && !c.account_suspended,
      }));

    // Por oferta: soma das campanhas ligadas a ela (mesmo resolvedor de produto das outras telas).
    const porOferta = new Map<string, { gasto: number; receita: number; campanhas: number }>();
    for (const c of campaigns) {
      if (c.spend <= 0) continue;
      const k = c.product_id || '(sem oferta ligada)';
      const o = porOferta.get(k) || { gasto: 0, receita: 0, campanhas: 0 };
      o.gasto += c.spend; o.receita += c.revenue; o.campanhas += 1;
      porOferta.set(k, o);
    }
    const ofertasPerdendo = [...porOferta.entries()]
      .map(([nome, o]) => ({ nome, ...o, lucro: o.receita - o.gasto }))
      .filter((o) => o.gasto >= GASTO_MIN && o.lucro < 0);
    const prejuizoOfertas = ofertasPerdendo.reduce((a, o) => a - o.lucro, 0);
    const piores_ofertas: Linha[] = ofertasPerdendo
      .sort((a, b) => a.lucro - b.lucro)
      .map((o) => ({
        id: o.nome, nome: o.nome, detalhe: `${o.campanhas} campanha(s)`,
        gasto: o.gasto, receita: o.receita, lucro: o.lucro, roas: o.gasto > 0 ? o.receita / o.gasto : 0,
        roas_sem: roasSem(o.receita, o.gasto),
        parte_prejuizo: prejuizoOfertas > 0 ? (-o.lucro / prejuizoOfertas) * 100 : 0,
        campanhas: o.campanhas,
      }));

    // Cenário: pausando as 3 piores que ainda estão rodando.
    const top3 = piores_campanhas.filter((c) => c.pode_pausar).slice(0, 3);
    const g3 = top3.reduce((a, c) => a + c.gasto, 0);
    const r3 = top3.reduce((a, c) => a + c.receita, 0);
    const cenario = {
      campanhas: top3.map((c) => c.nome),
      roas_atual: roasAtual,
      roas_sem_top3: top3.length ? roasSem(r3, g3) : null,
      lucro_extra_sem_top3: g3 - r3,
    };

    return NextResponse.json({
      period,
      totais: { gasto: G, receita: R, lucro: R - G, roas: roasAtual, prejuizo_das_perdedoras: prejuizoTotal },
      piores_campanhas, piores_ofertas, cenario,
    });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
