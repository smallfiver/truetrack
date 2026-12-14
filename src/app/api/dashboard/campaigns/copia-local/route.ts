import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/supabase';
import { metricasCampanhas } from '@/lib/metricas-campanhas';

// CAMPANHAS, SÓ DA CÓPIA LOCAL — a mesma conta e a mesma resposta de GET /api/dashboard/campaigns
// (lib/metricas-campanhas.ts), mas SEM disparar a reconferência de gasto no Google (reconciliarGasto).
// É a rota que a atualização automática das telas usa: recarregar a cada minuto não pode gastar a cota
// do Google Ads (15 mil operações por dia). Abrir a tela e o botão "Atualizar" continuam na rota de sempre.
export async function GET(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  try {
    return NextResponse.json(await metricasCampanhas(new URL(request.url).searchParams, 30, { funil: true }));
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : String(err) }, { status: 500 });
  }
}
