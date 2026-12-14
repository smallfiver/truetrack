import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/supabase';
import { d1Query } from '@/lib/d1';

// Recuperação por e-mail (Resend). O envio roda no monitor da VPS (run_recovery_email).
// A chave fica no kv_config e nunca volta pra tela.
export async function GET(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const [kv, stats, recent] = await Promise.all([
    d1Query("SELECT key, value FROM kv_config WHERE key IN ('RESEND_API_KEY', 'RECOVERY_EMAIL_FROM', 'RECOVERY_EMAIL_CONFIG')"),
    d1Query(
      `SELECT kind, SUM(status = 'enviado') AS sent, SUM(recovered_purchase_id IS NOT NULL) AS recovered,
              COALESCE(SUM(recovered_value), 0) AS revenue
       FROM upfiy_recovery_emails WHERE sent_at >= datetime('now', '-7 days') GROUP BY kind`
    ),
    d1Query(
      `SELECT id, kind, customer_name, product_name, status, error, sent_at, recovered_value
       FROM upfiy_recovery_emails ORDER BY id DESC LIMIT 40`
    ),
  ]);
  const get = (k: string) => kv.find((r) => r.key === k)?.value;
  let config: any = {};
  try {
    config = JSON.parse(get('RECOVERY_EMAIL_CONFIG') || '{}');
  } catch {}
  const key = get('RESEND_API_KEY');
  return NextResponse.json({
    keyConfigured: !!key,
    keyHint: key ? `••••${String(key).slice(-4)}` : null,
    from: get('RECOVERY_EMAIL_FROM') || '',
    enabled: !!config.enabled,
    stats,
    recent,
  });
}

// POST { key?, from?, enabled? }
export async function POST(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const b = await request.json().catch(() => ({}));
  const upsert = (k: string, v: string) =>
    d1Query('INSERT OR REPLACE INTO kv_config (key, value, updated_at) VALUES (?, ?, CURRENT_TIMESTAMP)', [k, v]);

  if (typeof b.key === 'string' && b.key.trim()) {
    const key = b.key.trim();
    if (!key.startsWith('re_')) return NextResponse.json({ error: 'A chave do Resend começa com re_' }, { status: 400 });
    // Confere a chave: listar domínios exige chave com permissão total; uma chave
    // "só envio" responde 401/403 aqui e mesmo assim serve — então só barra 400/erro de rede.
    const res = await fetch('https://api.resend.com/domains', { headers: { Authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(10000) }).catch(() => null);
    if (!res) return NextResponse.json({ error: 'Não consegui falar com o Resend agora, tente de novo' }, { status: 502 });
    if (res.status === 400) return NextResponse.json({ error: 'O Resend recusou a chave' }, { status: 400 });
    await upsert('RESEND_API_KEY', key);
  }
  if (typeof b.from === 'string') {
    const from = b.from.trim();
    if (from && !/^[^<>@]*<[^@\s]+@[^@\s]+\.[^@\s]+>$|^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(from)) {
      return NextResponse.json({ error: 'Remetente no formato: Nome <contato@seudominio.com>' }, { status: 400 });
    }
    await upsert('RECOVERY_EMAIL_FROM', from);
  }
  if (typeof b.enabled === 'boolean') {
    const cur = await d1Query("SELECT value FROM kv_config WHERE key = 'RECOVERY_EMAIL_CONFIG'");
    let cfg: any = {};
    try {
      cfg = JSON.parse(cur[0]?.value || '{}');
    } catch {}
    cfg.enabled = b.enabled;
    await upsert('RECOVERY_EMAIL_CONFIG', JSON.stringify(cfg));
  }
  return NextResponse.json({ ok: true });
}
