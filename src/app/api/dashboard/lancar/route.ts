import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/supabase';
import { d1Query } from '@/lib/d1';
import { acharProduto, lerProduto, listarProdutos } from '@/lib/produtos';
import { criarResolvedorDeProduto, findConnectedAccount } from '@/lib/google-ads-d1';

// LANÇAR EM CONTA NOVA. GET ?product_id= → as campanhas de maior sucesso do produto (os "modelos"), da melhor para a pior, e os gestores.
// POST { customer_id, produto } → liga a conta nova ao produto (só se ela ainda não tem produto). A campanha em si é criada pela rota de duplicar.
// "Maior sucesso" = lucro dos últimos 14 dias na cópia por hora (conversão do Google × gasto), só campanhas ativas, com gasto ≥ R$ 100,
// ≥ 3 conversões e ROAS ≥ 1, de tipos que o painel sabe duplicar (Demand Gen e Pesquisa).
const SUPORTADAS = new Set(['DEMAND_GEN', 'SEARCH']);
const lerTags = (v: unknown): string[] => { try { const l = JSON.parse(String(v || '[]')); return Array.isArray(l) ? l.map(String) : []; } catch { return []; } };

export async function GET(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const sp = new URL(request.url).searchParams;
  const produtos = (await listarProdutos(false)).map((p) => ({ name: p.name, label: p.label || p.name }));
  const gestores = (await d1Query('SELECT id, nome FROM upfiy_gestores WHERE ativo = 1 ORDER BY nome').catch(() => [] as any[])).map((g) => ({ id: String(g.id), nome: String(g.nome) }));
  const nome = lerProduto(sp);
  if (!nome) return NextResponse.json({ produtos, gestores, modelos: [] });
  const produto = await acharProduto(nome);
  if (!produto) return NextResponse.json({ error: 'Produto não encontrado.' }, { status: 404 });

  const d = (n: number) => new Date(Date.now() - 3 * 3600_000 - n * 86400_000).toISOString().slice(0, 10);
  const [{ produtoDe }, metas, perf] = await Promise.all([
    criarResolvedorDeProduto(),
    d1Query("SELECT customer_id, campaign_id, name, account_label, channel_type, budget FROM upfiy_campaign_meta WHERE status = 'ENABLED'"),
    d1Query('SELECT customer_id, campaign_id, SUM(cost) AS cost, SUM(conversions) AS conv, SUM(conv_value) AS val FROM upfiy_campaign_hourly WHERE date >= ? AND date <= ? GROUP BY customer_id, campaign_id', [d(14), d(1)]),
  ]);
  const p = new Map<string, { cost: number; conv: number; val: number }>(perf.map((r: any) => [`${r.customer_id}:${r.campaign_id}`, { cost: Number(r.cost) || 0, conv: Number(r.conv) || 0, val: Number(r.val) || 0 }]));
  // MODELO FIXO: o que você marcou com ⭐ para este produto (kv MODELO_OURO:<produto>) vai sempre em primeiro, mesmo que hoje esteja abaixo dos números de corte.
  const fixadoId = String((await d1Query('SELECT value FROM kv_config WHERE key = ?', [`MODELO_OURO:${produto.name}`]).catch(() => [] as any[]))[0]?.value || '');
  const todos = metas
    .filter((m: any) => SUPORTADAS.has(String(m.channel_type)) && produtoDe(String(m.customer_id), String(m.campaign_id)) === produto.name)
    .map((m: any) => {
      const x = p.get(`${m.customer_id}:${m.campaign_id}`) || { cost: 0, conv: 0, val: 0 };
      const id = `${m.customer_id}:${m.campaign_id}`;
      return { id, nome: String(m.name), conta: String(m.account_label || m.customer_id), tipo: String(m.channel_type), orcamento: Number(m.budget) || 0,
        gasto: x.cost, conv: x.conv, roas: x.cost > 0 ? x.val / x.cost : 0, lucro: x.val - x.cost, fixado: id === fixadoId };
    });
  const modelos = [
    ...todos.filter((m) => m.fixado),
    ...todos.filter((m) => !m.fixado && m.gasto >= 100 && m.conv >= 3 && m.roas >= 1).sort((a, b) => b.lucro - a.lucro),
  ].slice(0, 7);
  return NextResponse.json({ produtos, gestores, modelos, fixadoAusente: !!fixadoId && !todos.some((m) => m.fixado) });
}

export async function POST(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const b = await request.json().catch(() => ({}));
  const produto = await acharProduto(String(b.produto || ''));
  if (!produto) return NextResponse.json({ error: 'Produto não encontrado.' }, { status: 404 });
  // ⭐ Fixar (ou soltar) a campanha modelo deste produto.
  if (b.acao === 'fixar' || b.acao === 'desafixar') {
    if (b.acao === 'desafixar') { await d1Query('DELETE FROM kv_config WHERE key = ?', [`MODELO_OURO:${produto.name}`]); return NextResponse.json({ ok: true }); }
    if (!/^\d+:\d+$/.test(String(b.id || ''))) return NextResponse.json({ error: 'Campanha inválida.' }, { status: 400 });
    await d1Query('INSERT OR REPLACE INTO kv_config (key, value, updated_at) VALUES (?, ?, CURRENT_TIMESTAMP)', [`MODELO_OURO:${produto.name}`, String(b.id)]);
    return NextResponse.json({ ok: true });
  }
  const conta = await findConnectedAccount(String(b.customer_id || '').replace(/\D/g, ''));
  if (!conta) return NextResponse.json({ error: 'Conta não conectada.' }, { status: 404 });
  const atual = lerTags((await d1Query('SELECT products FROM google_ads_accounts WHERE customer_id = ? AND refresh_token IS NOT NULL', [conta.customerId]))[0]?.products);
  // Só liga conta que ainda não tem produto: mexer na etiqueta de uma conta que já roda mudaria o dash dos produtos.
  if (atual.length) return NextResponse.json({ ok: true, ligada: false, motivo: 'A conta já estava ligada a um produto: não mudei.' });
  await d1Query("UPDATE google_ads_accounts SET products = ?, updated_at = CURRENT_TIMESTAMP WHERE customer_id = ? AND refresh_token IS NOT NULL", [JSON.stringify([produto.name]), conta.customerId]);
  return NextResponse.json({ ok: true, ligada: true });
}
