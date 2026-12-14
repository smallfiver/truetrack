import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/supabase';
import { d1Query } from '@/lib/d1';
import { cacheGet, cacheSet } from '@/lib/cache';

// Configuração da recuperação por WhatsApp (o envio roda no monitor da VPS,
// vps-ads-monitor/monitor.py → run_recovery). Os padrões ficam lá; aqui só
// guardamos o que foi mudado na tela.
const KINDS = ['pix', 'abandoned_checkout', 'payment_refused'] as const;

export async function GET(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const key = `recovery:${user.id}:${request.url}`;
  const hit = cacheGet<any>(key, 10_000);
  if (hit) return NextResponse.json(hit);
  const [cfgRow, stats, potential, recent, quemEnvia] = await Promise.all([
    d1Query("SELECT value FROM kv_config WHERE key = 'RECOVERY_CONFIG'"),
    d1Query(
      `SELECT kind, SUM(status = 'enviada') AS sent, SUM(recovered_purchase_id IS NOT NULL) AS recovered,
              COALESCE(SUM(recovered_value), 0) AS revenue
       FROM upfiy_recovery_messages WHERE sent_at >= datetime('now', '-7 days') GROUP BY kind`
    ),
    d1Query(
      `SELECT event_name, COUNT(*) AS n FROM purchases
       WHERE event_name IN ('pix_generated', 'abandoned_checkout', 'payment_refused')
         AND customer_phone IS NOT NULL AND customer_phone != '' AND created_at >= datetime('now', '-7 days')
       GROUP BY event_name`
    ),
    d1Query(
      `SELECT id, kind, phone, customer_name, product_name, value, status, error, sent_at, recovered_value
       FROM upfiy_recovery_messages ORDER BY id DESC LIMIT 60`
    ),
    d1Query("SELECT key, value FROM kv_config WHERE key IN ('FUNNELS_ENABLED', 'WA_TOKEN')"),
  ]);
  let config: any = {};
  try {
    config = JSON.parse(cfgRow[0]?.value || '{}');
  } catch {}
  // Duas coisas podem mandar mensagem de recuperação: esta tela (chip do
  // WhatsApp) e os Funis de Recuperação. Quando os Funis estão ligados COM
  // WhatsApp oficial, o robô desliga o chip sozinho — então a tela precisa
  // avisar quem está no comando, senão parece que as duas mandam junto.
  const kvMapa = Object.fromEntries(quemEnvia.map((r) => [String(r.key), String(r.value || '')]));
  const comando = {
    funisLigados: kvMapa.FUNNELS_ENABLED === '1',
    whatsappOficial: !!kvMapa.WA_TOKEN,
  };
  const payload = { config, stats, potential, recent, comando };
  cacheSet(key, payload);
  return NextResponse.json(payload);
}

// PUT — salva só os campos conhecidos.
export async function PUT(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const b = await request.json().catch(() => ({}));
  const cfg: any = {};
  if (typeof b.enabled === 'boolean') cfg.enabled = b.enabled;
  for (const k of ['start_hour', 'end_hour', 'max_per_day', 'max_per_run'] as const) {
    if (b[k] != null && Number.isFinite(Number(b[k]))) cfg[k] = Math.max(0, Math.trunc(Number(b[k])));
  }
  if (cfg.max_per_run != null) cfg.max_per_run = Math.min(cfg.max_per_run, 15);
  if (cfg.max_per_day != null) cfg.max_per_day = Math.min(cfg.max_per_day, 300);
  for (const k of KINDS) {
    const v = b[k];
    if (!v || typeof v !== 'object') continue;
    cfg[k] = {};
    if (typeof v.enabled === 'boolean') cfg[k].enabled = v.enabled;
    if (v.delay_min != null) cfg[k].delay_min = Math.max(1, Math.trunc(Number(v.delay_min) || 1));
    if (typeof v.pt === 'string' && v.pt.trim()) cfg[k].pt = v.pt.slice(0, 1000);
    if (typeof v.es === 'string' && v.es.trim()) cfg[k].es = v.es.slice(0, 1000);
  }
  const cur = await d1Query("SELECT value FROM kv_config WHERE key = 'RECOVERY_CONFIG'");
  let merged: any = {};
  try {
    merged = JSON.parse(cur[0]?.value || '{}');
  } catch {}
  for (const [k, v] of Object.entries(cfg)) {
    merged[k] = v && typeof v === 'object' ? { ...(merged[k] || {}), ...(v as object) } : v;
  }
  await d1Query(
    "INSERT OR REPLACE INTO kv_config (key, value, updated_at) VALUES ('RECOVERY_CONFIG', ?, CURRENT_TIMESTAMP)",
    [JSON.stringify(merged)]
  );
  return NextResponse.json({ ok: true, config: merged });
}
