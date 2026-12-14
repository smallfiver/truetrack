import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/supabase';
import { d1Query } from '@/lib/d1';
import webpush from 'web-push';

/**
 * POST — envia Web Push.
 *  - Chamada interna (header x-internal-secret = NEXTAUTH_SECRET): envia para `user_id`
 *    do corpo, ou para TODOS os dispositivos se `user_id` vier vazio.
 *  - Usuário logado (sem o header): envia só para os dispositivos dele (útil como teste).
 */
let vapidConfigured = false;

function configureVapid(): string | null {
  const publicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
  const privateKey = process.env.VAPID_PRIVATE_KEY;
  if (!publicKey || !privateKey) {
    return 'Notificações push não configuradas: defina NEXT_PUBLIC_VAPID_PUBLIC_KEY e VAPID_PRIVATE_KEY no ambiente.';
  }
  if (!vapidConfigured) {
    try {
      webpush.setVapidDetails(process.env.VAPID_SUBJECT || 'mailto:dev@seudominio.com', publicKey, privateKey);
      vapidConfigured = true;
    } catch (err: any) {
      return `Chaves VAPID inválidas: ${err.message}`;
    }
  }
  return null;
}

// Segredo interno: NEXTAUTH_SECRET do ambiente OU kv_config.PUSH_INTERNAL_SECRET (é o que o Worker
// usa para avisar a venda na hora do webhook). Cache de 1 min.
let segredoKv: { at: number; v: string | null } | null = null;
async function segredoInterno(): Promise<string[]> {
  const out: string[] = [];
  if (process.env.NEXTAUTH_SECRET) out.push(process.env.NEXTAUTH_SECRET);
  if (!segredoKv || Date.now() - segredoKv.at > 60_000) {
    let v: string | null = null;
    try { v = (await d1Query("SELECT value FROM kv_config WHERE key = 'PUSH_INTERNAL_SECRET'"))[0]?.value || null; } catch { v = null; }
    segredoKv = { at: Date.now(), v: v ? String(v) : null };
  }
  if (segredoKv.v) out.push(segredoKv.v);
  return out;
}

export async function POST(request: NextRequest) {
  const secret = request.headers.get('x-internal-secret');
  const isInternal = !!secret && (await segredoInterno()).includes(secret);

  let targetUserId: string | null = null;
  if (!isInternal) {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    targetUserId = user.id;
  }

  const vapidError = configureVapid();
  if (vapidError) return NextResponse.json({ ok: false, error: vapidError }, { status: 503 });

  let body: any = {};
  try { body = await request.json(); } catch { /* corpo vazio */ }
  const { title, message, url } = body ?? {};
  if (isInternal) targetUserId = body?.user_id ? String(body.user_id) : null;

  let subs: any[];
  try {
    subs = targetUserId
      ? await d1Query('SELECT endpoint, p256dh, auth FROM upfiy_push_subscriptions WHERE user_id = ?', [targetUserId])
      : await d1Query('SELECT endpoint, p256dh, auth FROM upfiy_push_subscriptions');
  } catch (err: any) {
    return NextResponse.json({ ok: false, error: `Erro ao consultar inscrições: ${err.message}` }, { status: 500 });
  }

  if (!subs.length) return NextResponse.json({ ok: true, sent: 0, total: 0 });

  const payload = JSON.stringify({
    title: title ?? 'TrueTrack',
    body:  message ?? '',
    icon:  '/images/icon-192.png',
    badge: '/images/icon-192.png',
    data:  { url: url ?? '/dashboard/notifications' },
  });

  const expired: string[] = [];
  const results = await Promise.allSettled(
    subs.map((s) =>
      webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload)
        .catch((err: any) => {
          // 404/410 = inscrição expirada/cancelada no navegador
          if (err?.statusCode === 404 || err?.statusCode === 410) expired.push(s.endpoint);
          throw err;
        })
    )
  );

  let removed = 0;
  if (expired.length) {
    try {
      await d1Query(
        `DELETE FROM upfiy_push_subscriptions WHERE endpoint IN (${expired.map(() => '?').join(',')})`,
        expired
      );
      removed = expired.length;
    } catch (err) {
      console.error('[push/send] Falha ao remover inscrições expiradas:', err);
    }
  }

  const sent = results.filter((r) => r.status === 'fulfilled').length;
  return NextResponse.json({ ok: true, sent, total: subs.length, removed });
}
