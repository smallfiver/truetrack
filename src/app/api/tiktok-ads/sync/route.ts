import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/supabase';
import { listarContas } from '@/lib/tiktok-ads-d1';
import { sincronizarContas, contasTikTokDoProduto } from '@/lib/tiktok-sync';
import { cacheLimparPrefixo } from '@/lib/cache';

export const maxDuration = 300;

// Copia as métricas do TikTok para o banco agora (botão "Sincronizar agora").
//   { account_id?: string, product_id?: string, days?: 1..365 }
// Sem conta nem produto: todas as contas ativas. Sem days: 30 na primeira vez, 3 depois.
export async function POST(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const body = await request.json().catch(() => ({}));
  const contaId = body?.account_id == null ? null : String(body.account_id).trim();
  const produto = body?.product_id == null ? null : String(body.product_id).trim();
  const dias = body?.days == null ? undefined : Number(body.days);
  if (contaId !== null && !/^\d{1,30}$/.test(contaId)) return NextResponse.json({ error: 'account_id inválido.' }, { status: 400 });
  if (dias !== undefined && (!Number.isInteger(dias) || dias < 1 || dias > 365)) {
    return NextResponse.json({ error: 'days deve ser um número inteiro de 1 a 365.' }, { status: 400 });
  }

  try {
    let contas = produto ? await contasTikTokDoProduto(produto) : await listarContas(true);
    if (contaId) contas = contas.filter((a) => a.id === contaId);
    if (!contas.length) return NextResponse.json({ error: 'Nenhuma conta TikTok ativa para sincronizar.' }, { status: 404 });
    const resultado = await sincronizarContas(contas, dias);
    cacheLimparPrefixo('tiktok-produto:', 'painel:');
    return NextResponse.json({ ok: resultado.every((r) => !r.erro), contas: resultado, sincronizadoEm: new Date().toISOString() });
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Falha ao sincronizar.' }, { status: 500 });
  }
}
