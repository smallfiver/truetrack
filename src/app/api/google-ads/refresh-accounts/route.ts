import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/supabase';

/**
 * "Atualizar contas": quando alguém cria uma conta ou sub-conta nova dentro do Google Ads, ela não
 * aparece sozinha no painel — só descobrimos contas no momento do consentimento OAuth. Este botão pede
 * ao Worker para reusar o refresh_token de uma conta JÁ conectada daquele login e listar de novo o que
 * ele enxerga, sem pedir permissão outra vez. O segredo (TRACKING_WORKER_TASK_TOKEN) mora só no
 * ambiente do servidor — nunca chega ao navegador.
 */
export async function POST(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const body = await request.json().catch(() => ({}));
  const customerId = String(body.customer_id || '').trim();
  if (!customerId) return NextResponse.json({ error: 'Informe a conta.' }, { status: 400 });

  const base = (process.env.TRACKING_WORKER_URL || '').replace(/\/+$/, '');
  const token = process.env.TRACKING_WORKER_TASK_TOKEN;
  if (!base || !token) return NextResponse.json({ error: 'Atualização de contas não configurada no servidor.' }, { status: 500 });

  try {
    const r = await fetch(`${base}/oauth/google/refresh-accounts`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-task-token': token },
      body: JSON.stringify({ customer_id: customerId }),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) return NextResponse.json({ error: j.error || `HTTP ${r.status}` }, { status: r.status });
    return NextResponse.json(j);
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
