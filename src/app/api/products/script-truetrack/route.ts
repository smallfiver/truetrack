import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/supabase';
import { acharProduto, hostsDoProduto, lerProduto } from '@/lib/produtos';
import { chaveDe, criarChave, lerChaves, sincronizarDominios, tagScript } from '@/lib/script-truetrack';

// Script TrueTrack do produto (Integrações › UTMs). GET: chave/tag e domínios já cadastrados.
// POST { product, acao: 'gerar' }: cria a chave (o GTM + GA4 continuam saindo do "Gerar script" de sempre).
// POST { product, acao: 'sincronizar' }: cadastra sozinho os domínios onde a tag rodou.

export async function GET(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const produto = await acharProduto(lerProduto(new URL(request.url).searchParams));
  if (!produto) return NextResponse.json({ error: 'Produto não encontrado.' }, { status: 404 });
  const chave = chaveDe(await lerChaves(), produto.name);
  return NextResponse.json({ chave, tag: chave ? tagScript(chave) : null, dominios: hostsDoProduto(produto) });
}

export async function POST(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const body = await request.json().catch(() => ({}));
  const produto = await acharProduto(String(body.product || ''));
  if (!produto) return NextResponse.json({ error: 'Produto não encontrado.' }, { status: 404 });
  if (produto.kind !== 'front') return NextResponse.json({ error: 'Bump/upsell/downsell usam o script do produto principal.' }, { status: 400 });

  try {
    if (body.acao === 'gerar') {
      const chave = await criarChave(produto.name);
      return NextResponse.json({ ok: true, chave, tag: tagScript(chave) });
    }
    if (body.acao === 'sincronizar') {
      const chave = chaveDe(await lerChaves(), produto.name);
      if (!chave) return NextResponse.json({ ok: true, decisoes: [] });
      return NextResponse.json({ ok: true, decisoes: await sincronizarDominios(produto, chave) });
    }
  } catch (e) {
    console.error('script-truetrack:', e);
    return NextResponse.json({ error: 'Não consegui falar com o banco. Tente de novo.' }, { status: 500 });
  }
  return NextResponse.json({ error: 'Ação inválida.' }, { status: 400 });
}
