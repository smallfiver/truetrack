import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/supabase';
import { d1Query } from '@/lib/d1';

// Planilha do time: o dono cria a planilha, compartilha (Editor) com o e-mail do robô e
// cola o link aqui. O monitor da VPS (sync_sheet) preenche 1x por dia às 8h.
const ROBOT = 'robo-tracking@corded-streamer-498006-u8.iam.gserviceaccount.com';

export async function GET(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const rows = await d1Query("SELECT key, value FROM kv_config WHERE key IN ('REPORT_SHEET_ID', 'REPORT_SHEET_DAY')");
  const id = rows.find((r) => r.key === 'REPORT_SHEET_ID')?.value || null;
  return NextResponse.json({ robot: ROBOT, url: id ? `https://docs.google.com/spreadsheets/d/${id}` : null, last: rows.find((r) => r.key === 'REPORT_SHEET_DAY')?.value || null });
}

export async function POST(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const { url } = await request.json().catch(() => ({}));
  const m = String(url || '').match(/\/spreadsheets\/d\/([\w-]{20,})/);
  if (!m) return NextResponse.json({ error: 'Cole o link completo da planilha do Google' }, { status: 400 });
  await d1Query("INSERT OR REPLACE INTO kv_config (key, value, updated_at) VALUES ('REPORT_SHEET_ID', ?, CURRENT_TIMESTAMP)", [m[1]]);
  await d1Query("DELETE FROM kv_config WHERE key = 'REPORT_SHEET_DAY'"); // preenche na próxima rodada do monitor
  return NextResponse.json({ ok: true });
}
