import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/supabase';
import { lerPeriodo } from '@/lib/periodo';
import { lerProduto } from '@/lib/produtos';
import { datasDeCriacao, detalheCampanhas, type Nivel } from '@/lib/detalhe-campanhas';

// GET ?nivel=grupos|anuncios|palavras&range=7d|from&to  → linhas do Google Ads + vendas reais por UTM
// GET ?nivel=criacao                                   → { "<conta>:<campanha>": "2026-05-12" }
// &atualizar=1 (botão "Atualizar" da tela) ignora a leitura do Google guardada por 10 min e lê de novo.
export async function GET(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  try {
    const sp = new URL(request.url).searchParams;
    const nivel = sp.get('nivel');
    if (nivel === 'criacao') { const { mapa, erros } = await datasDeCriacao(); return NextResponse.json({ criacao: mapa, erros }); }
    if (nivel !== 'grupos' && nivel !== 'anuncios' && nivel !== 'palavras') return NextResponse.json({ error: 'Nível inválido' }, { status: 400 });
    const p = lerPeriodo(sp, 30);
    return NextResponse.json(await detalheCampanhas(nivel as Nivel, p.startDate, p.endDate, p.desdeUtc, p.ateUtc, lerProduto(sp), { forcar: sp.get('atualizar') === '1' }));
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
