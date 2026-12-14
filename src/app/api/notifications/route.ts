import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/supabase';
import { d1Query } from '@/lib/d1';

// Notificações do sininho, na tabela upfiy_notifications do D1.
// user_id NULL = notificação para todos os usuários do painel.

function toNotification(r: any) {
  let data = null;
  try {
    data = r.data ? JSON.parse(r.data) : null;
  } catch {
    data = null;
  }
  return {
    id: String(r.id),
    type: r.type,
    title: r.title,
    message: r.message,
    data,
    is_read: Number(r.is_read) === 1,
    created_at: `${String(r.created_at).replace(' ', 'T')}Z`,
  };
}

export async function GET(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const onlyUnread = new URL(request.url).searchParams.get('unread') === 'true';
  try {
    const rows = await d1Query(
      `SELECT * FROM upfiy_notifications
       WHERE (user_id = ? OR user_id IS NULL) ${onlyUnread ? 'AND is_read = 0' : ''}
       ORDER BY created_at DESC LIMIT 100`,
      [user.id]
    );
    const notifications = rows.map(toNotification);
    return NextResponse.json({ notifications, unread_count: notifications.filter((n) => !n.is_read).length });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}

export async function PATCH(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const body = await request.json();
  // o hook do sininho manda markAll; a versão antiga mandava mark_all_read
  if (body.mark_all_read || body.markAll) {
    await d1Query('UPDATE upfiy_notifications SET is_read = 1 WHERE (user_id = ? OR user_id IS NULL) AND is_read = 0', [user.id]);
    return NextResponse.json({ ok: true });
  }
  if (body.id) {
    await d1Query('UPDATE upfiy_notifications SET is_read = 1 WHERE id = ? AND (user_id = ? OR user_id IS NULL)', [Number(body.id), user.id]);
    return NextResponse.json({ ok: true });
  }
  return NextResponse.json({ error: 'id ou markAll obrigatório' }, { status: 400 });
}

export async function DELETE(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const id = new URL(request.url).searchParams.get('id');
  if (!id) return NextResponse.json({ error: 'id obrigatório' }, { status: 400 });
  await d1Query('DELETE FROM upfiy_notifications WHERE id = ? AND (user_id = ? OR user_id IS NULL)', [Number(id), user.id]);
  return NextResponse.json({ ok: true });
}
