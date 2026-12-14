import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/supabase';
import { d1Query } from '@/lib/d1';
import { acharProduto, listarProdutos, lerProduto, hostsDoProduto } from '@/lib/produtos';
import { chaveConfig, normalizarConfig } from '@/lib/produto-config';
import { webhookUrl, inboundToken, WORKER_BASE } from '@/lib/webhook-url';
import { randomBytes } from 'crypto';

// Mesmo padrão de src/app/api/utm-padrao/route.ts (quando não há UTM_PADRAO salvo).
const UTM_PADRAO_DEFAULT = '{lpurl}?utm_source={nome}&utm_campaign={campaignid}&utm_medium={adgroupid}&utm_content={creative}&utm_term={placement}::{keyword}&keyword={keyword}&device={device}&network={network}';
// Mesma lista que o Worker reconhece (detectPlatform em worker/worker.js) — se uma nova entrar lá, repita aqui.
const PLATAFORMAS = ['kirvano', 'kiwify', 'hotmart', 'monetizze', 'braip', 'eduzz', 'perfectpay', 'centerpag', 'cartpanda', 'ticto', 'greenn', 'lastlink', 'pepper', 'payt', 'appmax', 'yampi', 'doppus', 'mercadopago', 'pagseguro', 'stripe', 'whop', 'pag3b'];

/**
 * Configuração do painel de UM produto: webhook ligado/desligado, alertas e destino (painel/WhatsApp).
 *
 * A URL do webhook é a mesma de toda a empresa por plataforma — a plataforma de pagamento manda todos os
 * produtos para ela e o Worker separa pelo identificador de cada produto. O que "ativar webhook" liga aqui
 * é o recebimento e os alertas DESTE produto; por isso devolvemos também os identificadores cadastrados,
 * que são o que faz a venda cair no produto certo.
 */
export async function GET(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const nome = lerProduto(new URL(request.url).searchParams);
  const produto = await acharProduto(nome);
  if (!produto) return NextResponse.json({ error: 'Produto não encontrado.' }, { status: 404 });

  const [linha, recente, extras] = await Promise.all([
    d1Query('SELECT value FROM kv_config WHERE key = ?', [chaveConfig(produto.name)]),
    d1Query(
      `SELECT LOWER(platform) AS p, COUNT(*) AS n, MAX(created_at) AS ultimo FROM purchases
       WHERE product_name = ? AND created_at >= datetime('now', '-30 days') GROUP BY 1`,
      [produto.name]
    ),
    // GTM/GA4 dedicados de cada produto (gravados pelo tracking-setup-agent) e o padrão de UTM do Google Ads.
    d1Query("SELECT key, value FROM kv_config WHERE key IN ('PRODUCT_GTM_MAP', 'UTM_PADRAO')"),
  ]);
  let salvo: unknown = null;
  try { salvo = linha[0]?.value ? JSON.parse(String(linha[0].value)) : null; } catch { salvo = null; }
  let gtm: { gtm: string; ga4: string } | null = null;
  try {
    const mapa = JSON.parse(String(extras.find((e) => e.key === 'PRODUCT_GTM_MAP')?.value || '[]')) as { product: string; gtm: string; ga4: string }[];
    const m = mapa.find((x) => x.product === produto.name);
    if (m) gtm = { gtm: m.gtm, ga4: m.ga4 };
  } catch { gtm = null; }
  const utmGoogle = String(extras.find((e) => e.key === 'UTM_PADRAO')?.value || UTM_PADRAO_DEFAULT);
  const tok = await inboundToken();
  const urls = await Promise.all(PLATAFORMAS.map(async (p) => ({ plataforma: p, url: await webhookUrl(p), avisos30d: Number(recente.find((r) => r.p === p)?.n) || 0, ultimo: recente.find((r) => r.p === p)?.ultimo ?? null })));

  return NextResponse.json({
    produto: produto.name,
    config: normalizarConfig(salvo),
    salvo: !!linha[0],
    urls,
    tokenPendente: tok.pendente,
    identificadores: (produto as any).tokens ?? [],
    gtm,
    utmGoogle,
    dominios: hostsDoProduto(produto),
  });
}

export async function POST(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const body = await request.json().catch(() => ({}));
  const produto = (await listarProdutos(true)).find((p) => p.name === body.product);
  if (!produto) return NextResponse.json({ error: 'Produto não encontrado.' }, { status: 404 });
  const cfg = normalizarConfig(body.config);
  // Cada webhook do produto ganha uma chave própria (URL /webhook/<plataforma>/<chave>). O Worker lê o mapa
  // PRODUCT_WEBHOOK_KEYS para autenticar e saber de quem é a venda. Webhook removido = chave sai do mapa.
  for (const w of cfg.webhooks) if (!w.chave) w.chave = randomBytes(12).toString('hex');
  await d1Query("INSERT OR REPLACE INTO kv_config (key, value, updated_at) VALUES (?, ?, CURRENT_TIMESTAMP)", [chaveConfig(produto.name), JSON.stringify(cfg)]);
  try {
    const row = await d1Query("SELECT value FROM kv_config WHERE key = 'PRODUCT_WEBHOOK_KEYS'");
    let mapa: Record<string, { product: string; platform: string }> = {};
    try { mapa = JSON.parse(String(row[0]?.value || '{}')) || {}; } catch { mapa = {}; }
    for (const k of Object.keys(mapa)) if (mapa[k]?.product === produto.name) delete mapa[k];
    for (const w of cfg.webhooks) if (w.chave) mapa[w.chave] = { product: produto.name, platform: w.plataforma };
    await d1Query("INSERT OR REPLACE INTO kv_config (key, value, updated_at) VALUES ('PRODUCT_WEBHOOK_KEYS', ?, CURRENT_TIMESTAMP)", [JSON.stringify(mapa)]);
  } catch (e) {
    return NextResponse.json({ ok: true, config: cfg, aviso: `Config salva, mas não consegui gravar as chaves dos webhooks: ${(e as Error).message}` });
  }
  return NextResponse.json({ ok: true, config: cfg, urls: cfg.webhooks.map((w) => ({ id: w.id, url: `${WORKER_BASE}/webhook/${w.plataforma}/${w.chave}` })) });
}
