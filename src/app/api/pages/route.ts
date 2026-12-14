import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/supabase';
import { d1Query } from '@/lib/d1';

// Saúde das páginas dos anúncios (PageSpeed + Safe Browsing), calculada 1x por dia
// pelo monitor (check_pages). A chave do Google Cloud fica no kv_config e nunca volta pra tela.
export async function GET(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const rows = await d1Query("SELECT key, value FROM kv_config WHERE key IN ('PAGE_HEALTH', 'GOOGLE_API_KEY')");
  const health = rows.find((r) => r.key === 'PAGE_HEALTH')?.value;
  const key = rows.find((r) => r.key === 'GOOGLE_API_KEY')?.value;
  let data: any = { at: null, pages: {} };
  try {
    if (health) data = JSON.parse(health);
  } catch {}
  return NextResponse.json({ ...data, keyConfigured: !!key, keyHint: key ? `••••${String(key).slice(-4)}` : null });
}

// POST { key } — testa no PageSpeed e grava.
export async function POST(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const { key } = await request.json().catch(() => ({}));
  const clean = String(key || '').trim();
  if (!/^AIza[0-9A-Za-z_-]{30,}$/.test(clean)) {
    return NextResponse.json({ error: 'A chave do Google Cloud começa com AIza…' }, { status: 400 });
  }
  // Sem teste aqui: a chave é restrita ao IP do servidor, e esta tela pode estar
  // rodando em outro lugar. Quem usa (e valida) é o monitor da VPS — erro aparece
  // na lista de páginas.
  await d1Query("INSERT OR REPLACE INTO kv_config (key, value, updated_at) VALUES ('GOOGLE_API_KEY', ?, CURRENT_TIMESTAMP)", [clean]);
  // Roda a checagem na próxima rodada do monitor.
  await d1Query("DELETE FROM kv_config WHERE key = 'PAGES_CHECK_DAY'");
  return NextResponse.json({ ok: true });
}
