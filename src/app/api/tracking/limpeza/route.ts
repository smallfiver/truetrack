import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/supabase';
import { d1Query } from '@/lib/d1';

// Limpeza de eventos antigos (visitas/cliques em `events`) para o D1 não bater os 10 GB.
// Vendas (purchases) e conversões NUNCA são tocadas — só a jornada bruta de visita.
// Apaga em lotes pequenos porque o D1 limita o tempo de cada comando; a tela chama
// de novo enquanto `restantes` > 0. Apagar não encolhe o arquivo na hora: o espaço
// fica livre para as gravações novas (SQLite reaproveita as páginas).
const DIAS_MIN = 30;
const LOTE = 5000;
const LOTES_POR_CHAMADA = 10;

function dias(v: unknown) {
  const n = Number(v);
  return Number.isFinite(n) && n >= DIAS_MIN ? Math.floor(n) : 90;
}

export async function GET(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const d = dias(new URL(request.url).searchParams.get('days'));
  const [antigos, total] = await Promise.all([
    d1Query(`SELECT COUNT(*) AS n, MIN(created_at) AS primeiro FROM events WHERE created_at < datetime('now', ?)`, [`-${d} days`]),
    d1Query('SELECT COUNT(*) AS n FROM events'),
  ]);
  return NextResponse.json({
    days: d,
    antigos: Number(antigos[0]?.n || 0),
    primeiro: antigos[0]?.primeiro || null,
    total: Number(total[0]?.n || 0),
  });
}

// POST { days, confirm: true } — apaga até LOTE × LOTES_POR_CHAMADA linhas por chamada.
export async function POST(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const b = await request.json().catch(() => ({}));
  if (b.confirm !== true) return NextResponse.json({ error: 'Confirme a limpeza (confirm: true).' }, { status: 400 });
  const d = dias(b.days);
  const corte = `-${d} days`;

  let apagados = 0;
  for (let i = 0; i < LOTES_POR_CHAMADA; i++) {
    const antes = await d1Query(`SELECT COUNT(*) AS n FROM events WHERE created_at < datetime('now', ?)`, [corte]);
    const n = Number(antes[0]?.n || 0);
    if (n === 0) break;
    await d1Query(
      `DELETE FROM events WHERE id IN (SELECT id FROM events WHERE created_at < datetime('now', ?) ORDER BY created_at LIMIT ${LOTE})`,
      [corte]
    );
    apagados += Math.min(n, LOTE);
  }
  const resto = await d1Query(`SELECT COUNT(*) AS n FROM events WHERE created_at < datetime('now', ?)`, [corte]);
  return NextResponse.json({ ok: true, days: d, apagados, restantes: Number(resto[0]?.n || 0) });
}
