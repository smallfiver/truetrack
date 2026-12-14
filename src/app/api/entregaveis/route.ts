import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/supabase';
import { d1Query } from '@/lib/d1';

// Entregáveis: o que cada produto libera quando a venda é aprovada.
// O link de acesso em si é criado pelo Worker no momento da venda.

const TIPOS = ['link', 'arquivo', 'chave'] as const;

async function baseWorker() {
  const r = await d1Query("SELECT value FROM kv_config WHERE key = 'WORKER_URL'");
  return String(r[0]?.value || (process.env.TRACKING_WORKER_URL || 'https://track.seudominio.com')).replace(/\/+$/, '');
}

export async function GET(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const [itens, produtos, acessos, base] = await Promise.all([
    d1Query('SELECT * FROM upfiy_deliverables ORDER BY product, ordem, id'),
    // Produtos que realmente venderam — é por eles que o entregável é ligado.
    d1Query(
      `SELECT product_name AS nome, COUNT(*) AS vendas FROM purchases
       WHERE event_name = 'purchase' AND product_name IS NOT NULL AND created_at >= datetime('now', '-90 days')
       GROUP BY product_name ORDER BY vendas DESC`
    ),
    d1Query(
      `SELECT product,
              COUNT(*) AS liberados,
              SUM(CASE WHEN opens > 0 THEN 1 ELSE 0 END) AS abriram,
              SUM(CASE WHEN status != 'ativo' THEN 1 ELSE 0 END) AS encerrados
       FROM upfiy_access WHERE created_at >= datetime('now', '-90 days') GROUP BY product`
    ),
    baseWorker(),
  ]);

  const porProduto = new Map(acessos.map((a) => [String(a.product || ''), a]));
  return NextResponse.json({
    base,
    itens: itens.map((i) => ({
      id: Number(i.id), product: i.product, tipo: i.tipo, nome: i.nome,
      url: i.url, instrucoes: i.instrucoes, ordem: Number(i.ordem) || 0, enabled: Number(i.enabled) === 1,
    })),
    produtos: produtos.map((p) => {
      const a = porProduto.get(String(p.nome));
      return {
        nome: String(p.nome), vendas: Number(p.vendas) || 0,
        liberados: a ? Number(a.liberados) : 0,
        abriram: a ? Number(a.abriram) : 0,
        encerrados: a ? Number(a.encerrados) : 0,
      };
    }),
  });
}

export async function POST(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const b = await request.json().catch(() => ({}));

  const product = String(b.product || '').trim();
  const tipo = String(b.tipo || 'link');
  const nome = String(b.nome || '').trim();
  const url = String(b.url || '').trim();
  if (!product || !nome) return NextResponse.json({ error: 'Escolha o produto e dê um nome ao entregável' }, { status: 400 });
  if (!TIPOS.includes(tipo as typeof TIPOS[number])) return NextResponse.json({ error: 'Tipo inválido' }, { status: 400 });
  if (tipo !== 'chave' && url && !/^https?:\/\//i.test(url)) {
    return NextResponse.json({ error: 'O endereço precisa começar com https://' }, { status: 400 });
  }
  if (!url) return NextResponse.json({ error: tipo === 'chave' ? 'Informe o código' : 'Informe o endereço' }, { status: 400 });

  if (b.id) {
    await d1Query(
      'UPDATE upfiy_deliverables SET product = ?, tipo = ?, nome = ?, url = ?, instrucoes = ?, ordem = ?, enabled = ? WHERE id = ?',
      [product, tipo, nome, url, String(b.instrucoes || '').slice(0, 400) || null, Number(b.ordem) || 0, b.enabled === false ? 0 : 1, Number(b.id)]
    );
  } else {
    await d1Query(
      'INSERT INTO upfiy_deliverables (product, tipo, nome, url, instrucoes, ordem) VALUES (?, ?, ?, ?, ?, ?)',
      [product, tipo, nome, url, String(b.instrucoes || '').slice(0, 400) || null, Number(b.ordem) || 0]
    );
  }
  return NextResponse.json({ ok: true });
}

export async function DELETE(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const id = Number(new URL(request.url).searchParams.get('id'));
  if (!id) return NextResponse.json({ error: 'id obrigatório' }, { status: 400 });
  await d1Query('DELETE FROM upfiy_deliverables WHERE id = ?', [id]);
  return NextResponse.json({ ok: true });
}
