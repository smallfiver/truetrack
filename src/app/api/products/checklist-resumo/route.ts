import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/supabase';
import { d1Query } from '@/lib/d1';
import { listarProdutos } from '@/lib/produtos';

// Resumo do checklist (ver /api/products/checklist) de TODOS os produtos numa
// tacada só — pra mostrar o aviso "3/5 configurado" direto na lista de produtos,
// sem esperar o gestor entrar em cada um. Poucas consultas em lote em vez de uma
// por produto/conta (evita N+1 quando tem muitos produtos).
export async function GET(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const produtos = await listarProdutos();
  const [contas, logs, campRows, vendas30Rows] = await Promise.all([
    d1Query(
      'SELECT customer_id, enabled, conversion_action_id, products FROM google_ads_accounts WHERE refresh_token IS NOT NULL',
    ),
    d1Query(
      "SELECT detail, status FROM conversions_log WHERE destination = 'google_ads' " +
        "AND created_at >= datetime('now', '-7 days') ORDER BY created_at DESC LIMIT 1000",
    ),
    d1Query('SELECT DISTINCT customer_id, product_name FROM upfiy_campaign_settings WHERE product_name IS NOT NULL'),
    d1Query(
      "SELECT product_name, COUNT(*) AS n FROM purchases WHERE created_at >= datetime('now', '-30 days') " +
        'GROUP BY product_name',
    ),
  ]);

  // Último status por conta (o detail traz "conta <id>" no texto — não tem coluna própria).
  const ultimoPorConta = new Map<string, { status: string; detail: string }>();
  for (const l of logs) {
    const m = String(l.detail || '').match(/conta (\d{6,12})/);
    if (!m || ultimoPorConta.has(m[1])) continue;
    ultimoPorConta.set(m[1], { status: String(l.status), detail: String(l.detail || '') });
  }

  // Conta -> produto(s): pela etiqueta "products" da conta OU pela campanha já linkada.
  const porProdutoEtiqueta = new Map<string, Set<string>>();
  for (const c of contas) {
    let tags: string[] = [];
    try {
      const l = JSON.parse(String(c.products || '[]'));
      tags = Array.isArray(l) ? l.map(String) : [];
    } catch { /* sem etiqueta */ }
    for (const t of tags) {
      const k = t.trim().toLowerCase();
      if (!porProdutoEtiqueta.has(k)) porProdutoEtiqueta.set(k, new Set());
      porProdutoEtiqueta.get(k)!.add(String(c.customer_id));
    }
  }
  const porProdutoCampanha = new Map<string, Set<string>>();
  for (const r of campRows) {
    const k = String(r.product_name).trim().toLowerCase();
    if (!porProdutoCampanha.has(k)) porProdutoCampanha.set(k, new Set());
    porProdutoCampanha.get(k)!.add(String(r.customer_id));
  }
  const contasById = new Map(contas.map((c) => [String(c.customer_id), c]));
  const vendasPorProduto = new Map(vendas30Rows.map((r) => [String(r.product_name), Number(r.n) || 0]));

  const resumo = produtos.map((p) => {
    const alvo = p.name.trim().toLowerCase();
    const ids = new Set<string>([
      ...(porProdutoEtiqueta.get(alvo) || []),
      ...(porProdutoCampanha.get(alvo) || []),
    ]);
    const contasDoProduto = [...ids].map((id) => contasById.get(id)).filter(Boolean) as any[];
    const conectadas = contasDoProduto.filter((c) => Number(c.enabled) === 1);
    const comAcao = conectadas.filter((c) => c.conversion_action_id);
    const pendentesTermos = comAcao.filter((c) => {
      const u = ultimoPorConta.get(String(c.customer_id));
      return u && u.status === 'error' && u.detail.includes('termos de Conversoes Otimizadas');
    });
    const passos = [
      (vendasPorProduto.get(p.name) || 0) > 0,
      conectadas.length > 0,
      conectadas.length > 0 && comAcao.length === conectadas.length,
      comAcao.length > 0 && pendentesTermos.length === 0,
    ];
    return { name: p.name, label: p.label, prontos: passos.filter(Boolean).length, total: passos.length };
  });

  return NextResponse.json({ produtos: resumo });
}
