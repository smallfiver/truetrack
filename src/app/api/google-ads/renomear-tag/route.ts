import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/supabase';
import { listLiveAccounts, listConversionActions, renomearAcaoConversao, NOME_TAG_UPFIY } from '@/lib/google-ads-d1';

// Renomeia a ação de conversão do TrueTrack nas contas do Google Ads: "TAG UPFIY - Compra" e "Tracking CRM - Compra" -> NOME_TAG_UPFIY.
// O ID e o histórico da ação NÃO mudam. GET = só a prévia (não altera nada). POST { aplicar: true, contas?: string[] } = faz a troca.
// Só mexe em ação com o nome EXATO antigo e do tipo "envio por sistema". Duplicadas com data no nome, contas com mais de uma candidata
// e contas que já têm o nome novo ficam de fora e aparecem no relatório.
const ANTIGOS = ['TAG UPFIY - Compra', 'Tracking CRM - Compra'];

type Linha = { customerId: string; conta: string; acaoId: string | null; nome: string | null; plano: 'renomear' | 'ja_novo' | 'sem_acao' | 'varias' | 'duplicada' | 'erro'; detalhe?: string };

async function analisar(acc: any): Promise<Linha> {
  const base = { customerId: acc.customerId as string, conta: String(acc.label || acc.customerId) };
  try {
    const acoes = await listConversionActions(acc);
    if (acoes.some((a) => a.name === NOME_TAG_UPFIY && a.status === 'ENABLED')) return { ...base, acaoId: null, nome: NOME_TAG_UPFIY, plano: 'ja_novo' };
    const candidatas = acoes.filter((a) => ANTIGOS.includes(a.name) && a.type === 'UPLOAD_CLICKS' && a.status !== 'REMOVED');
    if (candidatas.length === 1) return { ...base, acaoId: candidatas[0].id, nome: candidatas[0].name, plano: 'renomear' };
    if (candidatas.length > 1) return { ...base, acaoId: null, nome: candidatas.map((c) => c.name).join(' + '), plano: 'varias', detalhe: 'mais de uma ação com nome antigo: resolva à mão' };
    const comData = acoes.find((a) => a.type === 'UPLOAD_CLICKS' && ANTIGOS.some((n) => a.name.startsWith(n + ' ')));
    if (comData) return { ...base, acaoId: comData.id, nome: comData.name, plano: 'duplicada', detalhe: 'nome com data no fim (ação duplicada): não mexi' };
    return { ...base, acaoId: null, nome: null, plano: 'sem_acao' };
  } catch (e) {
    return { ...base, acaoId: null, nome: null, plano: 'erro', detalhe: e instanceof Error ? e.message : String(e) };
  }
}

async function emLotes<T, R>(itens: T[], n: number, fn: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(itens.length);
  let i = 0;
  await Promise.all(Array.from({ length: n }, async () => { while (i < itens.length) { const k = i++; out[k] = await fn(itens[k]); } }));
  return out;
}

function resumo(linhas: Linha[]) {
  const c = (p: Linha['plano']) => linhas.filter((l) => l.plano === p).length;
  return { total: linhas.length, renomear: c('renomear'), jaNovo: c('ja_novo'), semAcao: c('sem_acao'), varias: c('varias'), duplicada: c('duplicada'), erro: c('erro') };
}

export async function GET(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  try {
    const contas = await listLiveAccounts();
    const linhas = await emLotes(contas as any[], 4, analisar);
    return NextResponse.json({ novoNome: NOME_TAG_UPFIY, resumo: resumo(linhas), linhas });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'Erro' }, { status: 400 });
  }
}

export async function POST(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const body = await request.json().catch(() => ({}));
  if (body.aplicar !== true) return NextResponse.json({ error: 'Confirmação ausente (aplicar: true).' }, { status: 400 });
  try {
    const so: string[] | null = Array.isArray(body.contas) ? body.contas.map(String) : null;
    const contas = (await listLiveAccounts() as any[]).filter((a) => !so || so.includes(a.customerId));
    // Reanalisa na hora (não confia em prévia antiga) e só aplica onde ainda faz sentido.
    const feito = await emLotes(contas, 3, async (acc) => {
      const l = await analisar(acc);
      if (l.plano !== 'renomear' || !l.acaoId) return l;
      try { await renomearAcaoConversao(acc, l.acaoId, NOME_TAG_UPFIY); return { ...l, plano: 'ja_novo' as const, detalhe: `renomeada (era "${l.nome}")` }; }
      catch (e) { return { ...l, plano: 'erro' as const, detalhe: e instanceof Error ? e.message : String(e) }; }
    });
    const renomeadas = feito.filter((l) => l.detalhe?.startsWith('renomeada')).length;
    return NextResponse.json({ ok: true, renomeadas, resumo: resumo(feito), linhas: feito });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'Erro' }, { status: 400 });
  }
}
