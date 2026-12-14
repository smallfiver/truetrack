import { NextRequest, NextResponse } from 'next/server';
import { d1Query } from '@/lib/d1';
import { getUserFromRequest } from '@/lib/supabase';

// Ponte do chip de RECUPERAÇÃO (serviço upfiy-recupera-wa na VPS, porta 3002).
// Separada da ponte do grupo (3001) — se esse chip cair, o grupo não cai junto.
const BRIDGE = process.env.RECOVERY_BRIDGE_URL || 'http://127.0.0.1:3002';

export async function GET(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  try {
    const res = await fetch(`${BRIDGE}/health`, { cache: 'no-store', signal: AbortSignal.timeout(5000) });
    const h = await res.json();
    return NextResponse.json({ online: true, connected: !!h.connected, me: String(h.me || '').split(':')[0] });
  } catch {
    return NextResponse.json({ online: false, connected: false, me: '' });
  }
}

// POST { number } → código de 8 dígitos pra digitar no WhatsApp do chip.
export async function POST(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const { number } = await request.json().catch(() => ({}));
  // Responder uma conversa: manda pelo mesmo chip e guarda a nossa mensagem.
  const corpo = await request.clone().json().catch(() => ({} as Record<string, unknown>));
  if (corpo && typeof corpo === 'object' && 'responder' in corpo) {
    const phone = String((corpo as Record<string, unknown>).phone ?? '').replace(/\D/g, '');
    const texto = String((corpo as Record<string, unknown>).text ?? '').trim();
    if (!phone || !texto) return NextResponse.json({ error: 'Telefone e mensagem são obrigatórios' }, { status: 400 });
    try {
      const res = await fetch(`${BRIDGE}/send`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ number: phone, text: texto }),
        signal: AbortSignal.timeout(15000),
      });
      const b = await res.json().catch(() => ({}));
      if (!res.ok) return NextResponse.json({ error: b?.error || `ponte respondeu ${res.status}` }, { status: 400 });
      // A ponte tambem registra pelo messages.upsert; o indice unico evita duplicar.
      await d1Query(
        `INSERT OR IGNORE INTO upfiy_wa_messages (phone, direction, text, wa_id, source, read_at)
         VALUES (?, 'out', ?, ?, 'chip', datetime('now'))`,
        [phone, texto, b?.id ? String(b.id) : null]
      );
      return NextResponse.json({ ok: true });
    } catch (err) {
      return NextResponse.json({ error: err instanceof Error ? err.message : 'falha ao enviar' }, { status: 500 });
    }
  }

  try {
    const res = await fetch(`${BRIDGE}/pair`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ number: String(number || '').replace(/\D/g, '') }),
      signal: AbortSignal.timeout(20000),
    });
    const body = await res.json();
    return NextResponse.json(body, { status: res.status });
  } catch (err: any) {
    return NextResponse.json({ error: `Ponte do chip fora do ar (${err.message})` }, { status: 503 });
  }
}
