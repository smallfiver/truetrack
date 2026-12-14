import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/supabase';
import { d1Query } from '@/lib/d1';

// Webhooks de saída: avisam um sistema seu (app, área de membros) quando a
// venda acontece. O Worker é quem dispara, assinado com o segredo de cada um.

const EVENTOS = ['purchase', 'refund', 'chargeback', 'pix_generated', 'abandoned_checkout', 'payment_refused'];

export async function GET(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const [hooks, entregas] = await Promise.all([
    d1Query('SELECT * FROM upfiy_webhooks_out ORDER BY id'),
    d1Query(
      `SELECT webhook_id, status, COUNT(*) AS n, MAX(created_at) AS ultima, MAX(erro) AS erro
       FROM upfiy_webhook_deliveries WHERE created_at >= datetime('now', '-7 days')
       GROUP BY webhook_id, status`
    ),
  ]);

  return NextResponse.json({
    eventos: EVENTOS,
    hooks: hooks.map((h) => {
      const meus = entregas.filter((e) => Number(e.webhook_id) === Number(h.id));
      const ok = meus.find((e) => e.status === 'entregue');
      const err = meus.find((e) => e.status === 'erro');
      return {
        id: Number(h.id), nome: h.nome, url: h.url, product: h.product || '',
        eventos: String(h.eventos || 'purchase').split(',').filter(Boolean),
        enabled: Number(h.enabled) === 1,
        // O segredo só aparece uma vez, na criação. Aqui vai só o começo.
        secretPreview: String(h.secret || '').slice(0, 6) + '…',
        ultimoStatus: h.last_status || null, ultimoEm: h.last_at || null, falhas: Number(h.falhas) || 0,
        entregues7d: ok ? Number(ok.n) : 0,
        erros7d: err ? Number(err.n) : 0,
        ultimoErro: err ? err.erro : null,
      };
    }),
  });
}

export async function POST(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const b = await request.json().catch(() => ({}));

  const nome = String(b.nome || '').trim();
  const url = String(b.url || '').trim();
  const eventos = (Array.isArray(b.eventos) ? b.eventos : ['purchase']).filter((e: string) => EVENTOS.includes(e));
  if (!nome || !url) return NextResponse.json({ error: 'Dê um nome e informe o endereço' }, { status: 400 });
  if (!/^https:\/\//i.test(url)) return NextResponse.json({ error: 'O endereço precisa começar com https:// (sem isso os dados iriam abertos na rede)' }, { status: 400 });
  if (!eventos.length) return NextResponse.json({ error: 'Escolha pelo menos um evento' }, { status: 400 });

  if (b.id) {
    await d1Query(
      'UPDATE upfiy_webhooks_out SET nome = ?, url = ?, product = ?, eventos = ?, enabled = ? WHERE id = ?',
      [nome, url, String(b.product || '') || null, eventos.join(','), b.enabled === false ? 0 : 1, Number(b.id)]
    );
    return NextResponse.json({ ok: true });
  }

  // O segredo só é mostrado agora: depois disso fica só no banco.
  const secret = 'whsec_upfiy_' + crypto.randomUUID().replace(/-/g, '');
  await d1Query(
    'INSERT INTO upfiy_webhooks_out (nome, url, product, eventos, secret) VALUES (?, ?, ?, ?, ?)',
    [nome, url, String(b.product || '') || null, eventos.join(','), secret]
  );
  return NextResponse.json({ ok: true, secret });
}

export async function DELETE(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const id = Number(new URL(request.url).searchParams.get('id'));
  if (!id) return NextResponse.json({ error: 'id obrigatório' }, { status: 400 });
  await d1Query('DELETE FROM upfiy_webhook_deliveries WHERE webhook_id = ?', [id]);
  await d1Query('DELETE FROM upfiy_webhooks_out WHERE id = ?', [id]);
  return NextResponse.json({ ok: true });
}
