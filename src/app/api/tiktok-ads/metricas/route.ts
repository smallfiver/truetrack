import { NextRequest, NextResponse, after } from 'next/server';
import { getUserFromRequest } from '@/lib/supabase';
import { lerPeriodo } from '@/lib/periodo';
import { lerProduto } from '@/lib/produtos';
import { compras, montarFunil, ms, vendasPor } from '@/lib/funil-produto';
import { metricasTikTok } from '@/lib/tiktok-leitura';
import { DINHEIRO, derivar, somar, type NivelMetrica, type Somas } from '@/lib/tiktok-metricas';
import { converterMoeda } from '@/lib/fx';
import { sincronizarVelhas } from '@/lib/tiktok-sync';

const NIVEIS: NivelMetrica[] = ['campanha', 'grupo', 'anuncio'];
const FOLGA_FIM_MS = 24 * 3600_000;

// Métricas do TikTok lidas do banco, por nível:
//   ?product_id=&range=7d&nivel=campanha|grupo|anuncio&parent=<id da campanha ou do grupo>
// Vendas reais (TrueTrack): campanha por utm_campaign = id da campanha; anúncio por utm_content = id do anúncio;
// grupo = soma dos anúncios dele. Mesma regra de venda/vendido junto do painel do produto.
export async function GET(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const sp = request.nextUrl.searchParams;
  const nivel = (sp.get('nivel') || 'campanha') as NivelMetrica;
  if (!NIVEIS.includes(nivel)) return NextResponse.json({ error: 'nivel deve ser campanha, grupo ou anuncio.' }, { status: 400 });
  const parent = sp.get('parent')?.trim() || null;
  if (parent && !/^\d{1,30}$/.test(parent)) return NextResponse.json({ error: 'parent inválido.' }, { status: 400 });
  const produto = lerProduto(sp);

  try {
    const per = lerPeriodo(sp, 7);
    const m = await metricasTikTok(produto, per.startDate, per.endDate, nivel, parent);
    if (m.contas.length) after(() => sincronizarVelhas(m.contas));

    // vendas reais do produto no período (com folga no fim para o upsell que chega depois)
    // Contas todas na mesma moeda (ex.: USD): a tela mostra nela, não em reais. Moedas misturadas ficam em reais.
    const moedas = [...new Set(m.contas.map((a) => a.currency || 'BRL'))];
    const moeda = moedas.length === 1 ? moedas[0] : 'BRL';
    const div = moeda === 'BRL' ? 1 : (await converterMoeda(1, moeda, 'BRL')).valor || 1;
    const somasNaMoeda = (s: Somas) => Object.fromEntries(Object.entries(s).map(([k, v]) => [k, DINHEIRO.has(k) ? v / div : v])) as Somas;

    let vendaDe: (l: { id: string }) => { n: number; v: number } | null = () => null;
    {
      const ateMais = new Date(ms(per.ateUtc) + FOLGA_FIM_MS).toISOString().slice(0, 19).replace('T', ' ');
      const todas = await compras(per.desdeUtc, ateMais);
      // Dash Geral (sem produto): cada compra ligada à campanha conta como venda, como a Utmify faz.
      const F = produto ? montarFunil(todas, produto) : { vendas: todas, junto: [] as ReturnType<typeof montarFunil>['junto'] };
      const vendas = F.vendas.filter((c) => c.created_at <= per.ateUtc);
      const ids = new Set(vendas.map((v) => v.id));
      const junto = F.junto.filter((j) => ids.has(j.pai));
      if (nivel === 'campanha') {
        const porCamp = vendasPor(vendas, junto, (c) => c.utm_campaign);
        vendaDe = (l) => porCamp.get(l.id) ?? { n: 0, v: 0 };
      } else {
        const porAd = vendasPor(vendas, junto, (c) => c.utm_content);
        const adsDoGrupo = new Map<string, string[]>();
        for (const e of m.entidades) {
          if (e.level !== 'ad') continue;
          const g = String(e.adgroup_id);
          adsDoGrupo.set(g, [...(adsDoGrupo.get(g) || []), String(e.id)]);
        }
        vendaDe = nivel === 'anuncio'
          ? (l) => porAd.get(l.id) ?? { n: 0, v: 0 }
          : (l) => (adsDoGrupo.get(l.id) || []).reduce((s, ad) => { const x = porAd.get(ad); return x ? { n: s.n + x.n, v: s.v + x.v } : s; }, { n: 0, v: 0 });
      }
    }

    let total: Somas = {};
    let vendasTot = 0;
    let receitaTot = 0;
    const linhas = m.linhas.map((l0) => {
      const l = { ...l0, somas: somasNaMoeda(l0.somas), budgetBrl: l0.budget };
      const v0 = vendaDe(l);
      const v = v0 && { n: v0.n, v: v0.v / div };
      const gasto = l.somas.spend ?? 0;
      total = somar(total, l.somas);
      if (v) { vendasTot += v.n; receitaTot += v.v; }
      return {
        ...l, derivadas: derivar(l.somas),
        vendas: v?.n ?? null, receita: v?.v ?? null,
        cpaReal: v && v.n > 0 ? gasto / v.n : null,
        roas: v && gasto > 0 ? v.v / gasto : null,
        lucro: v ? v.v - gasto : null,
      };
    });
    const gastoTot = total.spend ?? 0;
    return NextResponse.json({
      moeda, nivel, parent, periodo: { startDate: per.startDate, endDate: per.endDate, days: per.days },
      contas: m.contas.map((a) => ({ id: a.id, name: a.name, currency: a.currency, lastSyncedAt: a.lastSyncedAt, lastError: a.lastError })),
      erros: m.erros, sincronizadoEm: m.sincronizadoEm,
      linhas,
      total: {
        somas: total, derivadas: derivar(total),
        vendas: vendasTot, receita: receitaTot,
        cpaReal: vendasTot > 0 ? gastoTot / vendasTot : null, roas: gastoTot > 0 ? receitaTot / gastoTot : null,
        lucro: receitaTot - gastoTot,
      },
    });
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Falha ao ler as métricas do TikTok.' }, { status: 500 });
  }
}
