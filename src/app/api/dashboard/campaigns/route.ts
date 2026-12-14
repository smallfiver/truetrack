import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/supabase';
import { d1Query } from '@/lib/d1';
import { metricasCampanhas } from '@/lib/metricas-campanhas'; import { podeReconciliar, reconciliarGasto } from '@/lib/reconciliar-gasto';

// CAMPANHAS — a conta em si (gasto × venda real, CPA, ROAS, lucro, veredito) mora em
// lib/metricas-campanhas.ts, compartilhada com o ranking "quem está sugando o ROI".
export async function GET(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  try {
    // Em segundo plano (no máx. a cada 30 min): reconfere os últimos 7 dias de gasto contra o Google e conserta o que divergir.
    if (podeReconciliar(30)) void reconciliarGasto(7).catch(() => { /* a tela não depende disso */ });
    return NextResponse.json(await metricasCampanhas(new URL(request.url).searchParams, 30, { funil: true }));
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}

/** POST { id: "<customerId>:<campaignId>", cpa_target } — salva a meta de CPA da campanha (antes ficava só na memória da tela). */
export async function POST(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const b = await request.json().catch(() => ({}));
  const [cid, camp] = String(b.id || '').split(':');
  if (!/^\d+$/.test(cid || '') || !/^\d+$/.test(camp || '')) return NextResponse.json({ error: 'Campanha inválida' }, { status: 400 });
  const v = Number(b.cpa_target);
  const alvo = Number.isFinite(v) && v > 0 ? v : null;
  await d1Query(
    `INSERT INTO upfiy_campaign_settings (customer_id, campaign_id, cpa_target, updated_at) VALUES (?, ?, ?, CURRENT_TIMESTAMP)
     ON CONFLICT(customer_id, campaign_id) DO UPDATE SET cpa_target = excluded.cpa_target, updated_at = CURRENT_TIMESTAMP`,
    [cid, camp, alvo]
  );
  return NextResponse.json({ ok: true, cpa_target: alvo });
}
