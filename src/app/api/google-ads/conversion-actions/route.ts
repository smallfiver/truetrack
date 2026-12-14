import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/supabase';
import { d1Query } from '@/lib/d1';
import {
  ehNossaAcao,
  listConnectedAccounts,
  listConversionActions,
  setConversionActionPrimary,
} from '@/lib/google-ads-d1';
import { garantirTagNativa } from '@/lib/tag-nativa';

// Ação de conversão de cada conta = para onde o Worker do tracking manda as
// vendas (google_ads_accounts.conversion_action_id). Sem ela, nenhuma venda
// chega ao Google Ads e o algoritmo otimiza no escuro.

async function accountById(accountId: unknown) {
  const id = Number(accountId);
  if (!id) throw new Error('accountId obrigatório.');
  const acc = (await listConnectedAccounts()).find((a: any) => a.id === id);
  if (!acc) throw new Error('Conta não encontrada ou desconectada.');
  return acc;
}

export async function GET(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  try {
    const acc = await accountById(request.nextUrl.searchParams.get('accountId'));
    const [actions, rows] = await Promise.all([
      listConversionActions(acc),
      d1Query('SELECT conversion_action_id FROM google_ads_accounts WHERE id = ?', [acc.id]),
    ]);
    return NextResponse.json({ actions, selected: rows[0]?.conversion_action_id || null });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 400 });
  }
}

// POST { accountId, action: 'select', conversionActionId }
//      { accountId, action: 'create', primary?: boolean }
//      { accountId, action: 'set_primary', conversionActionId, primary: boolean }
//      { accountId, action: 'clear' }
export async function POST(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  try {
    const body = await request.json();
    const acc = await accountById(body.accountId);

    if (body.action === 'clear') {
      await d1Query('UPDATE google_ads_accounts SET conversion_action_id = NULL, updated_at = CURRENT_TIMESTAMP WHERE id = ?', [acc.id]);
      return NextResponse.json({ ok: true, selected: null });
    }

    if (body.action === 'select') {
      const target = String(body.conversionActionId || '');
      const actions = await listConversionActions(acc);
      const found = actions.find((a) => a.id === target);
      if (!found) return NextResponse.json({ error: 'Ação de conversão não existe nesta conta.' }, { status: 400 });
      if (!found.uploadable) {
        return NextResponse.json(
          { error: 'Essa ação é do tipo "tag do site" e não aceita vendas enviadas pelo tracking. Use uma do tipo "Importar → cliques" ou crie uma nova.' },
          { status: 400 }
        );
      }
      await d1Query('UPDATE google_ads_accounts SET conversion_action_id = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?', [target, acc.id]);
      return NextResponse.json({ ok: true, selected: target });
    }

    if (body.action === 'create') {
      // Não cria mais a "TAG TrueTrack - Compra" (decisão do dono, 16/11/2026): cria/reaproveita a tag NATIVA de compra
      // + meta "META COMPRA" (lib/tag-nativa.ts). A TAG TrueTrack que já existir continua sendo o destino do envio (não é tocada).
      const actions = await listConversionActions(acc);
      const nossa = actions.find((a) => ehNossaAcao(a.name) && a.uploadable);
      if (nossa) await d1Query('UPDATE google_ads_accounts SET conversion_action_id = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?', [nossa.id, acc.id]);
      const g = await garantirTagNativa(acc);
      return NextResponse.json({ ok: true, selected: nossa?.id || null, name: g.nome, reaproveitada: !g.criada, motivo: g.motivo, nativa: g, meta: { ok: true, criada: g.meta.criada, nome: g.meta.nome } });
    }

    if (body.action === 'set_primary') {
      await setConversionActionPrimary(acc, String(body.conversionActionId || ''), Boolean(body.primary));
      return NextResponse.json({ ok: true });
    }

    return NextResponse.json({ error: 'action inválida.' }, { status: 400 });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 400 });
  }
}
