import { NextRequest, NextResponse } from 'next/server';
import { d1Query } from '@/lib/d1';
import { listarProdutos } from '@/lib/produtos';
import { extensaoAutorizada } from '@/lib/extensao';

// Para a extensão do AdsPower: produtos (dashboards), gestores ativos e o link de conexão do Google.
export async function GET(request: NextRequest) {
  if (!(await extensaoAutorizada(request))) return NextResponse.json({ error: 'Token inválido.' }, { status: 401 });
  const [produtos, gestores] = await Promise.all([
    listarProdutos(false),
    d1Query('SELECT id, nome FROM upfiy_gestores WHERE ativo = 1 OR ativo IS NULL ORDER BY nome').catch(() => [] as any[]),
  ]);
  const base = (process.env.TRACKING_WORKER_URL || '').replace(/\/+$/, '');
  return NextResponse.json({
    produtos: produtos.map((p) => ({ name: p.name, label: p.label || p.name })),
    gestores: gestores.map((g) => ({ id: Number(g.id), nome: String(g.nome) })),
    conectarUrl: base ? `${base}/oauth/google/connect-new` : null,
  });
}
