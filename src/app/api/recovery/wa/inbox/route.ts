import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/supabase';
import { d1Query } from '@/lib/d1';

// Caixa de conversas do WhatsApp da recuperação.
//
// POST  ← a ponte do chip manda cada mensagem que chega ou sai (token compartilhado).
// GET   → a tela lista as conversas, ou as mensagens de um número.
// PUT   → marca a conversa como lida.

const soDigitos = (v: unknown) => String(v ?? '').replace(/\D/g, '');

export async function POST(request: NextRequest) {
  // A ponte roda na própria VPS e não tem login: autentica por token.
  const token = process.env.WA_INBOX_TOKEN;
  const enviado = request.headers.get('x-inbox-token');
  if (!token || enviado !== token) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const b = await request.json().catch(() => ({}));
  const phone = soDigitos(b.phone);
  const direction = b.direction === 'out' ? 'out' : 'in';
  const texto = String(b.text ?? '').slice(0, 4000);
  if (!phone || !texto) return NextResponse.json({ error: 'phone e text obrigatórios' }, { status: 400 });

  await d1Query(
    `INSERT OR IGNORE INTO upfiy_wa_messages (phone, direction, text, wa_id, source, push_name, read_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [phone, direction, texto, b.wa_id ? String(b.wa_id) : null, String(b.source || 'chip'),
     b.push_name ? String(b.push_name).slice(0, 80) : null,
     // O que nós mesmos enviamos já nasce lido: só resposta de cliente vira pendência.
     direction === 'out' ? new Date().toISOString().slice(0, 19).replace('T', ' ') : null]
  );
  return NextResponse.json({ ok: true });
}

export async function GET(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const phone = soDigitos(new URL(request.url).searchParams.get('phone'));

  // Uma conversa
  if (phone) {
    const [mensagens, pessoa] = await Promise.all([
      d1Query(
        `SELECT id, direction, text, created_at, source, push_name FROM upfiy_wa_messages
         WHERE phone = ? ORDER BY id DESC LIMIT 200`,
        [phone]
      ),
      // Quem é essa pessoa: última compra/evento com este telefone.
      d1Query(
        `SELECT customer_name, first_name, customer_email, product_name, event_name, __BRL__ AS valor, created_at
         FROM purchases WHERE customer_phone LIKE ? ORDER BY id DESC LIMIT 5`,
        [`%${phone.slice(-9)}`]
      ),
    ]);
    return NextResponse.json({ phone, mensagens: mensagens.reverse(), historico: pessoa });
  }

  // Lista de conversas, a mais recente primeiro
  const conversas = await d1Query(
    `SELECT m.phone,
            MAX(m.id) AS ultima_id,
            MAX(m.created_at) AS ultima_em,
            SUM(CASE WHEN m.direction = 'in' AND m.read_at IS NULL THEN 1 ELSE 0 END) AS nao_lidas,
            COUNT(*) AS total,
            MAX(m.push_name) AS push_name
     FROM upfiy_wa_messages m GROUP BY m.phone ORDER BY ultima_id DESC LIMIT 100`
  );
  const ids = conversas.map((c) => Number(c.ultima_id)).filter(Boolean);
  const ultimas = ids.length
    ? await d1Query(`SELECT id, text, direction FROM upfiy_wa_messages WHERE id IN (${ids.map(() => '?').join(',')})`, ids)
    : [];
  const porId = new Map(ultimas.map((u) => [Number(u.id), u]));

  return NextResponse.json({
    conversas: conversas.map((c) => {
      const u = porId.get(Number(c.ultima_id));
      return {
        phone: String(c.phone),
        nome: c.push_name || null,
        ultima: u ? { texto: String(u.text || '').slice(0, 120), minha: u.direction === 'out' } : null,
        em: c.ultima_em,
        naoLidas: Number(c.nao_lidas) || 0,
        total: Number(c.total) || 0,
      };
    }),
    naoLidasTotal: conversas.reduce((a, c) => a + (Number(c.nao_lidas) || 0), 0),
  });
}

export async function PUT(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const b = await request.json().catch(() => ({}));
  const phone = soDigitos(b.phone);
  if (!phone) return NextResponse.json({ error: 'phone obrigatório' }, { status: 400 });
  await d1Query(
    "UPDATE upfiy_wa_messages SET read_at = datetime('now') WHERE phone = ? AND direction = 'in' AND read_at IS NULL",
    [phone]
  );
  return NextResponse.json({ ok: true });
}
