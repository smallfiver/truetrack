import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/supabase';
import { d1Query } from '@/lib/d1';
import { inboundToken } from '@/lib/webhook-url';

// Chaves da Stripe, da Whop e da 3B Pagamentos. Ficam na tabela kv_config do D1, que é de onde o
// Worker lê na hora que o webhook chega. O valor NUNCA volta para a tela:
// a API só diz se está configurada ou não.

const CHAVES = {
  STRIPE_SECRET_KEY: { rotulo: 'Chave restrita da Stripe', prefixo: /^(sk|rk)_/ },
  STRIPE_WEBHOOK_SECRET: { rotulo: 'Segredo do webhook da Stripe', prefixo: /^whsec_/ },
  WHOP_WEBHOOK_TOKEN: { rotulo: 'Token do webhook da Whop', prefixo: /./ },
  // 3B: Integrações → Webhook → copiar o segredo (assina cada venda com HMAC; o Worker confere).
  PAG3B_WEBHOOK_SECRET: { rotulo: 'Segredo do webhook da 3B Pagamentos', prefixo: /./ },
} as const;
type Chave = keyof typeof CHAVES;

async function workerUrl() {
  const row = await d1Query("SELECT value FROM kv_config WHERE key = 'WORKER_URL'");
  return String(row[0]?.value || (process.env.TRACKING_WORKER_URL || 'https://track.seudominio.com')).replace(/\/+$/, '');
}

export async function GET(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const nomes = Object.keys(CHAVES);
  const [rows, base, inbound] = await Promise.all([
    d1Query(`SELECT key, value FROM kv_config WHERE key IN (${nomes.map(() => '?').join(',')})`, nomes),
    workerUrl(),
    inboundToken(),
  ]);
  const setado = new Map(rows.map((r) => [String(r.key), String(r.value || '').length > 0]));
  const token = rows.find((r) => r.key === 'WHOP_WEBHOOK_TOKEN')?.value;
  return NextResponse.json({
    chaves: nomes.map((k) => ({ key: k, rotulo: CHAVES[k as Chave].rotulo, configurada: !!setado.get(k) })),
    webhooks: {
      stripe: `${base}/webhook/stripe`,
      whop: token ? `${base}/webhook/whop?token=${encodeURIComponent(String(token))}` : `${base}/webhook/whop`,
      pag3b: `${base}/webhook/pag3b${inbound.token ? `?wtoken=${encodeURIComponent(inbound.token)}` : ''}`,
    },
    // Credencial de API no formato da UTMify: mesmo corpo de docs.utmify.com.br/send-orders, token no
    // cabeçalho x-api-token. Serve para qualquer plataforma/ferramenta que deixe escolher a URL.
    apiUtmify: { url: `${base}/api-credentials/orders`, token: inbound.token },
    // Só as vendas que realmente chegaram — serve de prova de que ligou certo.
    vendas: await d1Query(
      `SELECT platform, COUNT(*) AS n, MAX(created_at) AS ultima FROM purchases
       WHERE platform IN ('stripe', 'whop', 'pag3b') GROUP BY platform`
    ),
  });
}

export async function POST(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const b = await request.json().catch(() => ({}));
  const key = String(b.key || '') as Chave;
  const value = String(b.value || '').trim();
  if (!(key in CHAVES)) return NextResponse.json({ error: 'Chave desconhecida' }, { status: 400 });
  if (b.apagar) {
    await d1Query('DELETE FROM kv_config WHERE key = ?', [key]);
    return NextResponse.json({ ok: true });
  }
  if (!value) return NextResponse.json({ error: 'Cole a chave antes de salvar' }, { status: 400 });
  if (!CHAVES[key].prefixo.test(value)) {
    return NextResponse.json({ error: `Isso não parece ${CHAVES[key].rotulo.toLowerCase()} — confira se copiou o campo certo.` }, { status: 400 });
  }
  await d1Query('INSERT INTO kv_config (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', [key, value]);
  return NextResponse.json({ ok: true });
}
