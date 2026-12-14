import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/supabase';
import { d1Query } from '@/lib/d1';
import { excludePlacement, findConnectedAccount, removeExclusion } from '@/lib/google-ads-d1';

// POST { items: [{ customer_id, placement, type, name, reason }] } — exclusão em nível
// de conta no Google Ads. Só roda com clique no painel (nunca sozinho), no máx. 30 por vez.
export async function POST(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const b = await request.json().catch(() => ({}));
  const items: any[] = Array.isArray(b.items) ? b.items.slice(0, 30) : [];
  if (!items.length) return NextResponse.json({ error: 'Nada para excluir' }, { status: 400 });
  const results = [];
  for (const it of items) {
    try {
      const acc = await findConnectedAccount(String(it.customer_id));
      if (!acc) throw new Error('conta não conectada');
      const st = await d1Query('SELECT account_status FROM ads_account_status WHERE customer_id = ?', [String(it.customer_id)]);
      if (['SUSPENDED', 'CANCELED', 'CLOSED'].includes(String(st[0]?.account_status))) {
        throw new Error('esta conta está suspensa no Google — conta suspensa não aceita alteração');
      }
      const rn = await excludePlacement(acc, String(it.type), String(it.placement));
      await d1Query(
        'INSERT INTO upfiy_exclusions (customer_id, placement, type, name, reason, resource_name) VALUES (?, ?, ?, ?, ?, ?)',
        [it.customer_id, it.placement, it.type, String(it.name || '').slice(0, 120), String(it.reason || '').slice(0, 200), rn]
      );
      results.push({ placement: it.placement, ok: true });
    } catch (err: any) {
      const msg = String(err.message || err);
      // Já estava excluído no Google: registra como feito.
      if (/already exists|duplicate/i.test(msg)) {
        await d1Query('INSERT INTO upfiy_exclusions (customer_id, placement, type, name, reason) VALUES (?, ?, ?, ?, ?)', [
          it.customer_id, it.placement, it.type, String(it.name || '').slice(0, 120), 'já estava excluído',
        ]);
        results.push({ placement: it.placement, ok: true, note: 'já estava excluído' });
      } else results.push({ placement: it.placement, ok: false, error: msg.slice(0, 160) });
    }
  }
  return NextResponse.json({ results });
}

// DELETE ?id= — desfaz a exclusão no Google Ads e tira do registro.
export async function DELETE(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const id = Number(new URL(request.url).searchParams.get('id'));
  const row = (await d1Query('SELECT customer_id, resource_name FROM upfiy_exclusions WHERE id = ?', [id]))[0];
  if (!row) return NextResponse.json({ error: 'Exclusão não encontrada' }, { status: 404 });
  if (row.resource_name) {
    const acc = await findConnectedAccount(String(row.customer_id));
    if (!acc) return NextResponse.json({ error: 'Conta não conectada' }, { status: 400 });
    try {
      await removeExclusion(acc, String(row.resource_name));
    } catch (err: any) {
      if (!/not found|NOT_FOUND/i.test(String(err.message))) {
        return NextResponse.json({ error: String(err.message).slice(0, 200) }, { status: 500 });
      }
    }
  }
  await d1Query('DELETE FROM upfiy_exclusions WHERE id = ?', [id]);
  return NextResponse.json({ ok: true });
}
