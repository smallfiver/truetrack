import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/supabase';
import { listConnectedAccounts, sincronizarCampanhasDaConta } from '@/lib/google-ads-d1';

// "Buscar campanhas do Google agora": lê as campanhas da conta (ou de todas) direto no Google e atualiza a cópia local que o painel exibe.
// Sem isso, uma campanha criada direto no Google Ads só aparece quando o monitor da VPS passa pela conta (a cada ~30 min).
// POST { accountId?: number }  — sem accountId, faz todas as contas ativas (4 por vez).
export async function POST(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  try {
    const body = await request.json().catch(() => ({}));
    const todas = await listConnectedAccounts();
    const id = Number(body?.accountId);
    const alvo = id ? todas.filter((a: any) => a.id === id) : todas.filter((a: any) => a.enabled !== false);
    if (id && !alvo.length) return NextResponse.json({ error: 'Conta não encontrada ou desconectada.' }, { status: 404 });

    const resultados: { conta: string; total?: number; novas?: number; nomesNovos?: string[]; erro?: string }[] = [];
    let i = 0;
    await Promise.all(Array.from({ length: Math.min(4, alvo.length) }, async () => {
      while (i < alvo.length) {
        const acc = alvo[i++];
        try { resultados.push({ conta: String(acc.label || acc.customerId), ...(await sincronizarCampanhasDaConta(acc)) }); }
        catch (e) { resultados.push({ conta: String(acc.label || acc.customerId), erro: e instanceof Error ? e.message.slice(0, 160) : String(e) }); }
      }
    }));

    const novas = resultados.reduce((s, r) => s + (r.novas || 0), 0);
    const comErro = resultados.filter((r) => r.erro);
    return NextResponse.json({
      ok: true,
      contas: resultados.length,
      novas,
      nomesNovos: resultados.flatMap((r) => (r.nomesNovos || []).map((n) => `${r.conta}: ${n}`)).slice(0, 8),
      comErro: comErro.length,
      erros: comErro.slice(0, 5).map((r) => `${r.conta}: ${r.erro}`),
      message: novas ? `${novas} campanha(s) nova(s) encontrada(s).` : 'Nenhuma campanha nova: o painel já está igual ao Google Ads.',
    });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
