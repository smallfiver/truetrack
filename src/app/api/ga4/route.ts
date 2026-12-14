import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/supabase';
import { listPropertiesCached, propertiesOverview, propertyVideoMarks, propertyDemographics, ga4Swr, ga4SwrFresco } from '@/lib/ga4';
import { periodFromRange } from '../vturb/_range';
import { lerPeriodo } from '@/lib/periodo';
import { d1Query } from '@/lib/d1';

/** Dentro deste prazo devolve o guardado sem falar com o GA4 (igual a antes). */
const FRESCO_MS = 15 * 60_000;
/** Passado o "fresco": devolve o guardado na hora e atualiza por trás, até este limite. */
const VELHO_HOJE_MS = 2 * 3600_000;     // período que inclui hoje (o próprio GA4 já atrasa algumas horas)
const VELHO_FECHADO_MS = 24 * 3600_000; // período já fechado (ontem para trás)

// GET /api/ga4?range=7d            → todas as propriedades (uma por produto)
// GET /api/ga4?range=7d&property=  → marcas da VSL + aparelhos de um produto
// GET /api/ga4?range=7d&property=&demografia=1 → idade, gênero e aparelho de quem visita x quem compra
// &fresh=1 em qualquer uma: busca tudo de novo no GA4, sem usar o guardado.
export async function GET(request: NextRequest) {
  const sp = new URL(request.url).searchParams;
  const { startDate, endDate, days } = lerPeriodo(sp, 7);
  const property = (sp.get('property') || '').replace(/\D/g, '');
  const demografia = sp.get('demografia') === '1';
  const forcar = sp.get('fresh') === '1';
  const key = `${property}:${demografia}:${startDate}:${endDate}`;

  // Vendas REAIS do rastreador por produto (produto principal), pra comparar com as "Compras" do GA4,
  // que só conta a compra que conseguiu ligar a uma visita. Sempre lidas na hora (não entram no cache);
  // a leitura sai junto com a conferência do login, em vez de depois de tudo.
  const reais: Promise<Record<string, number>> | null = property ? null : d1Query(
    "SELECT COALESCE(product_name, '') AS pn, COUNT(*) AS n FROM purchases WHERE event_name = 'purchase' AND COALESCE(purchase_type, 'front') = 'front' AND datetime(created_at, '-3 hours') BETWEEN ? AND ? GROUP BY 1",
    [startDate + ' 00:00:00', endDate + ' 23:59:59']
  ).catch(() => [] as any[]).then((linhas) => {
    const mapa: Record<string, number> = {};
    for (const l of linhas) mapa[String(l.pn)] = Number(l.n) || 0;
    return mapa;
  });
  const comReais = async (data: any) => (reais && data?.products ? { ...data, vendas_reais: await reais } : data);
  // Nada fresco guardado: já vai buscando a lista de propriedades enquanto confere o login.
  if (!property && (forcar || !ga4SwrFresco(key, FRESCO_MS))) listPropertiesCached().catch(() => {});

  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  try {
    const hoje = new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 10);
    const r = await ga4Swr<any>(key, async () => {
      if (property && demografia) return { data: { demografia: await propertyDemographics(property, startDate, endDate) } };
      if (property) return { data: await propertyVideoMarks(property, startDate, endDate) };
      const props = await listPropertiesCached(forcar);
      const part = await propertiesOverview(props, startDate, endDate);
      const rows = [];
      for (const x of part) if (x.status === 'fulfilled') rows.push(x.value);
      const data = { products: rows.filter((x) => x.users > 0).sort((a, b) => b.users - a.users), empty: rows.filter((x) => x.users === 0).map((x) => x.name), period: { startDate, endDate, days } };
      // Faltou alguma propriedade: guarda só por 30 s, para a próxima abertura já tentar completar.
      return { data, degradado: rows.length < props.length };
    }, { frescoMs: FRESCO_MS, velhoMs: endDate >= hoje ? VELHO_HOJE_MS : VELHO_FECHADO_MS, forcar });
    // `atualizado_em` = quando o GA4 foi lido; `atualizando` = há uma leitura nova a caminho.
    return NextResponse.json({ ...(await comReais(r.data)), atualizado_em: new Date(r.at).toISOString(), atualizando: r.atualizando });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
