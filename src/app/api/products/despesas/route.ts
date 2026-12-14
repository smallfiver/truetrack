import { NextRequest, NextResponse } from 'next/server';
import { randomUUID } from 'crypto';
import { getUserFromRequest } from '@/lib/supabase';
import { d1Query } from '@/lib/d1';
import { lerPeriodo } from '@/lib/periodo';
import { listarProdutos, lerProduto } from '@/lib/produtos';
import { lerDespesas, chaveDespesas } from '@/lib/produto-despesas';

/**
 * Despesas PRÓPRIAS de um produto (o que não é anúncio nem taxa de plataforma: freelancer, ferramenta,
 * edição de vídeo…). Entram no lucro do painel do produto. Ficam em kv_config, chave `PROD_DESP:<produto>`,
 * como lista JSON — poucas linhas por produto, então não precisa de tabela.
 */
const DATA = /^\d{4}-\d{2}-\d{2}$/;
const MAX_ITENS = 500;

export async function GET(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const sp = new URL(request.url).searchParams;
  const produto = lerProduto(sp);
  if (!produto) return NextResponse.json({ error: 'Informe o produto.' }, { status: 400 });
  const per = lerPeriodo(sp, 30);
  const todas = await lerDespesas(produto);
  const doPeriodo = todas.filter((d) => d.data >= per.startDate && d.data <= per.endDate).sort((a, b) => b.data.localeCompare(a.data));
  return NextResponse.json({
    periodo: { startDate: per.startDate, endDate: per.endDate },
    despesas: doPeriodo,
    total: doPeriodo.reduce((s, d) => s + d.valor, 0),
    categorias: [...new Set(todas.map((d) => d.categoria).filter(Boolean))],
  });
}

export async function POST(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const body = await request.json().catch(() => ({}));
  const produto = (await listarProdutos(true)).find((p) => p.name === body.product);
  if (!produto) return NextResponse.json({ error: 'Produto não encontrado.' }, { status: 404 });

  const lista = await lerDespesas(produto.name);
  if (body.action === 'add') {
    const valor = Number(String(body.valor).replace(',', '.'));
    const data = String(body.data || '');
    const descricao = String(body.descricao || '').trim().slice(0, 120);
    if (!Number.isFinite(valor) || valor <= 0 || valor > 10_000_000) return NextResponse.json({ error: 'Valor inválido.' }, { status: 400 });
    if (!DATA.test(data)) return NextResponse.json({ error: 'Data inválida.' }, { status: 400 });
    if (!descricao) return NextResponse.json({ error: 'Escreva uma descrição.' }, { status: 400 });
    if (lista.length >= MAX_ITENS) return NextResponse.json({ error: 'Limite de despesas deste produto atingido.' }, { status: 400 });
    lista.push({ id: randomUUID(), data, categoria: String(body.categoria || 'Outros').trim().slice(0, 40) || 'Outros', descricao, valor });
  } else if (body.action === 'del') {
    const antes = lista.length;
    const nova = lista.filter((d) => d.id !== body.id);
    if (nova.length === antes) return NextResponse.json({ error: 'Despesa não encontrada.' }, { status: 404 });
    lista.length = 0; lista.push(...nova);
  } else {
    return NextResponse.json({ error: 'Ação inválida.' }, { status: 400 });
  }
  await d1Query('INSERT OR REPLACE INTO kv_config (key, value, updated_at) VALUES (?, ?, CURRENT_TIMESTAMP)', [chaveDespesas(produto.name), JSON.stringify(lista)]);
  return NextResponse.json({ ok: true });
}
