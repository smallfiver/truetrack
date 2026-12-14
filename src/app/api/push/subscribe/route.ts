import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/supabase';
import { d1Query } from '@/lib/d1';

// POST — salva (upsert por endpoint) a subscription Web Push do usuário
export async function POST(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  let sub: any;
  try { sub = await request.json(); } catch { sub = null; }
  if (!sub?.endpoint || typeof sub.endpoint !== 'string') {
    return NextResponse.json({ error: 'Subscription inválida.' }, { status: 400 });
  }

  try {
    await d1Query(
      `INSERT INTO upfiy_push_subscriptions (user_id, endpoint, p256dh, auth, created_at)
       VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP)
       ON CONFLICT(endpoint) DO UPDATE SET
         user_id = excluded.user_id,
         p256dh  = excluded.p256dh,
         auth    = excluded.auth`,
      [user.id, sub.endpoint, sub.keys?.p256dh ?? '', sub.keys?.auth ?? '']
    );
    // O Safari no iPhone troca o endereço da inscrição de vez em quando (o app pede de novo
    // sozinho) e a antiga nunca expira sozinha — toda venda avisava duas vezes no mesmo aparelho.
    // Mesmo serviço de push (mesmo prefixo da URL) = mesmo tipo de aparelho: mantém só a mais nova.
    try {
      const prefixo = new URL(sub.endpoint).origin + '/';
      await d1Query(
        `DELETE FROM upfiy_push_subscriptions WHERE user_id = ? AND endpoint LIKE ? AND endpoint != ?`,
        [user.id, `${prefixo}%`, sub.endpoint]
      );
    } catch { /* limpeza é conveniência; a inscrição nova já foi salva */ }
  } catch (err: any) {
    return NextResponse.json({ error: `Erro ao salvar inscrição: ${err.message}` }, { status: 500 });
  }

  return NextResponse.json({ ok: true });
}

// DELETE — remove a subscription do usuário
export async function DELETE(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  let endpoint: string | undefined;
  try { endpoint = (await request.json())?.endpoint; } catch { /* sem corpo */ }
  if (!endpoint) return NextResponse.json({ error: 'endpoint é obrigatório.' }, { status: 400 });

  try {
    await d1Query('DELETE FROM upfiy_push_subscriptions WHERE user_id = ? AND endpoint = ?', [user.id, endpoint]);
  } catch (err: any) {
    return NextResponse.json({ error: `Erro ao remover inscrição: ${err.message}` }, { status: 500 });
  }

  return NextResponse.json({ ok: true });
}
