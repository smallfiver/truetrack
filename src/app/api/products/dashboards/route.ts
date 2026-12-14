import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/supabase';
import { d1Query } from '@/lib/d1';
import { listarProdutos } from '@/lib/produtos';
import { lerOcultos } from '@/lib/dash-ocultos';
import { carregarVendas } from '@/lib/vendas-unificadas';
import { chaveConfig, normalizarConfig } from '@/lib/produto-config';

// Lista da tela Avançado → Dashboards: um por produto principal, com o que falta pra ele rastrear
// (identificadores, GTM, webhook) e o movimento dos últimos 30 dias. Bump/upsell não têm dashboard.
export async function GET(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  // Vendas dos últimos 30 dias pela regra de venda única (front + bump + upsell + downsell = 1 venda), por produto principal.
  const fim = new Date().toISOString().slice(0, 19).replace('T', ' ');
  const ini = new Date(Date.now() - 30 * 86_400_000).toISOString().slice(0, 19).replace('T', ' ');
  const [produtos, cfgs, gtmRow, vendasUnicas, ultimas, totais] = await Promise.all([
    listarProdutos(true),
    d1Query("SELECT key, value FROM kv_config WHERE key LIKE 'PROD_CFG:%'"),
    d1Query("SELECT value FROM kv_config WHERE key = 'PRODUCT_GTM_MAP'"),
    carregarVendas(ini, fim),
    d1Query(`SELECT product_name AS pn, MAX(created_at) AS u FROM purchases WHERE event_name = 'purchase' GROUP BY 1`),
    d1Query(`SELECT product_name AS pn, COUNT(*) AS n FROM purchases WHERE event_name = 'purchase' GROUP BY 1`),
  ]);
  let gtm: { product: string; gtm: string }[] = [];
  try { gtm = JSON.parse(String(gtmRow[0]?.value || '[]')); } catch { gtm = []; }
  const cfgDe = (nome: string) => {
    const r = cfgs.find((c) => c.key === chaveConfig(nome));
    try { return normalizarConfig(r ? JSON.parse(String(r.value)) : null); } catch { return normalizarConfig(null); }
  };
  const agora = Date.now();
  const ocultos = await lerOcultos();
  // Árvore: o que vem depois de um front (até o próximo front) é bump/upsell/downsell dele.
  const filhosDe = new Map<string, string[]>();
  let donoAtual: string | null = null;
  for (const p of produtos.filter((x) => x.active).sort((a, b) => a.position - b.position)) {
    if (p.kind === 'front') { donoAtual = p.name; filhosDe.set(p.name, []); }
    else if (donoAtual) filhosDe.get(donoAtual)!.push(p.label || p.name);
  }
  const dashboards = produtos.filter((p) => p.kind === 'front').sort((a, b) => a.position - b.position).map((p) => {
    const cfg = cfgDe(p.name);
    const ultima = ultimas.find((u) => u.pn === p.name)?.u;
    const meus = vendasUnicas.filter((v) => v.produto === p.name);
    const filhos = filhosDe.get(p.name) || [];
    return {
      receita30d: meus.reduce((s, v) => s + v.receita, 0), extras: filhos,
      id: p.name, nome: p.label || p.name, ativo: p.active, oculto: ocultos.includes(p.name), cpaTarget: p.cpaTarget,
      descricao: cfg.exibicao.descricao, moeda: cfg.exibicao.moeda, fuso: cfg.exibicao.fuso,
      identificadores: { checkout: p.tokens.filter((t) => t.type === 'checkout').length, dominio: p.tokens.filter((t) => t.type === 'domain').length, texto: p.tokens.filter((t) => t.type !== 'checkout' && t.type !== 'domain').length },
      gtm: gtm.find((g) => g.product === p.name)?.gtm || null,
      webhooks: cfg.webhooks.length,
      vendas30d: meus.length,
      vendasTotal: Number(totais.find((v) => v.pn === p.name)?.n) || 0,
      ultimaVenda: ultima ? String(ultima) : null,
      diasSemVenda: ultima ? Math.floor((agora - new Date(String(ultima).replace(' ', 'T') + 'Z').getTime()) / 86_400_000) : null,
      filhos: filhos.length,
    };
  });
  return NextResponse.json({ dashboards, outros: produtos.filter((p) => p.kind !== 'front').length });
}
