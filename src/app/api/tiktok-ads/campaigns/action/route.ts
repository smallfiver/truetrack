import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/supabase';
import { cacheLimparPrefixo } from '@/lib/cache';
import { listarContas, mudarOrcamentoDiario, OrcamentoNaoSuportado } from '@/lib/tiktok-ads-d1';
import { anotarOrcamento, anotarStatus, mudarOrcamentoGrupo, mudarStatusNivel, type Nivel } from '@/lib/tiktok-sync';

const NIVEIS: Nivel[] = ['campanha', 'grupo', 'anuncio'];
const ID = /^\d{1,30}$/;
const ORCAMENTO_MAX = 10_000_000;

// Muda campanha, grupo ou anúncio de verdade no TikTok. Só por clique do usuário na tela.
//   { advertiserId, nivel?: 'campanha'|'grupo'|'anuncio' (padrão campanha), id (ou campaignId), action: 'pause'|'enable' }
//   { advertiserId, nivel: 'campanha'|'grupo', id, action: 'budget', dailyBudget: number > 0 }
export async function POST(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const body = await request.json().catch(() => ({}));
  const advertiserId = String(body?.advertiserId ?? '');
  const nivel = (body?.nivel ?? 'campanha') as Nivel;
  const id = String(body?.id ?? body?.campaignId ?? '');
  const action = String(body?.action ?? '');
  if (!ID.test(advertiserId) || !ID.test(id)) return NextResponse.json({ error: 'advertiserId e id (números) são obrigatórios.' }, { status: 400 });
  if (!NIVEIS.includes(nivel)) return NextResponse.json({ error: 'nivel inválido.' }, { status: 400 });

  try {
    const acc = (await listarContas(false)).find((a) => a.id === advertiserId);
    if (!acc) return NextResponse.json({ error: 'Conta TikTok não encontrada.' }, { status: 404 });

    if (action === 'pause' || action === 'enable') {
      await mudarStatusNivel(acc, nivel, id, action === 'enable');
      await anotarStatus(acc.id, nivel, id, action === 'enable');
    } else if (action === 'budget') {
      const valor = Number(body?.dailyBudget);
      if (!Number.isFinite(valor) || valor <= 0 || valor > ORCAMENTO_MAX) {
        return NextResponse.json({ error: 'Informe um orçamento diário maior que zero.' }, { status: 400 });
      }
      if (nivel === 'anuncio') return NextResponse.json({ error: 'Anúncio não tem orçamento: mude no grupo ou na campanha.' }, { status: 400 });
      if (nivel === 'campanha') await mudarOrcamentoDiario(acc, id, valor);
      else await mudarOrcamentoGrupo(acc, id, valor);
      await anotarOrcamento(acc.id, nivel, id, Math.round(valor * 100) / 100);
    } else {
      return NextResponse.json({ error: 'action inválida.' }, { status: 400 });
    }
    cacheLimparPrefixo('tiktok-produto:', 'painel:');
    return NextResponse.json({ ok: true });
  } catch (err: any) {
    const status = err instanceof OrcamentoNaoSuportado ? 422 : 502;
    return NextResponse.json({ error: err.message || 'Erro no TikTok.' }, { status });
  }
}
