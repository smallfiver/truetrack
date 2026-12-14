import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/supabase';
import { d1Query } from '@/lib/d1';
import { lerPeriodo } from '@/lib/periodo';
import { lerProduto } from '@/lib/produtos';
import { contaEstaSuspensa, findConnectedAccount } from '@/lib/google-ads-d1';
import { excluirPosicionamento, lerPosicionamentos, TIPO_PT } from '@/lib/posicionamentos';

// "Onde o anúncio apareceu": canais do YouTube, vídeos, apps e sites por campanha.
//
// GET  ?range=30d|from&to  [&account=123] [&campaign=456] [&tipo=YOUTUBE_CHANNEL] [&product_id=...] [&atualizar=1]
//      Lê o Google (2 consultas por conta), guardado por 24 h: a cota diária vale para todas as telas.
//      `atualizar=1` força nova leitura (gasta cota de novo).
// POST { itens: [{ customer_id, campaign_id, tipo, id, nome, nivel: 'campanha'|'conta' }] }
//      Exclui no Google Ads (critério negativo na campanha ou na conta). Só roda com clique no painel, no máx. 30 por vez.
export async function GET(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const sp = new URL(request.url).searchParams;
  const { startDate, endDate, days } = lerPeriodo(sp, 30);
  const account = (sp.get('account') || '').replace(/\D/g, '');
  const campaign = (sp.get('campaign') || '').replace(/\D/g, '');
  const tipo = (sp.get('tipo') || '').toUpperCase();
  const produto = lerProduto(sp);
  try {
    const r = await lerPosicionamentos(startDate, endDate, { contas: account ? [account] : undefined, produto, forcar: sp.get('atualizar') === '1' });
    let itens = r.itens;
    if (campaign) itens = itens.filter((p) => p.campaignId === campaign);
    if (tipo && tipo !== 'TODOS') itens = itens.filter((p) => p.tipo === tipo);
    const totais = itens.reduce((a, p) => ({ gasto: a.gasto + p.gasto, cliques: a.cliques + p.cliques, impressoes: a.impressoes + p.impressoes, conversoesGoogle: a.conversoesGoogle + p.conversoesGoogle }),
      { gasto: 0, cliques: 0, impressoes: 0, conversoesGoogle: 0 });
    return NextResponse.json({
      ...r, itens, totais, tipos: TIPO_PT,
      period: { startDate, endDate, days }, product: produto,
      // Honesto na tela: a API não liga a venda ao canal em Demand Gen (utm_term chega "::").
      avisoVendas: 'O Google não informa em qual canal, vídeo, app ou site cada venda nasceu em campanhas Demand Gen. Aqui aparecem gasto, cliques, impressões e CTR, e as conversões que a própria conta do Google registra.',
    });
  } catch (err: any) {
    return NextResponse.json({ error: String(err.message || err).slice(0, 300) }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const b = await request.json().catch(() => ({}));
  const itens: any[] = Array.isArray(b.itens) ? b.itens.slice(0, 30) : [];
  if (!itens.length) return NextResponse.json({ error: 'Nada para excluir' }, { status: 400 });
  const resultados: { chave: string; ok: boolean; erro?: string; nota?: string }[] = [];
  for (const it of itens) {
    const customerId = String(it.customer_id || '').replace(/\D/g, '');
    const campaignId = String(it.campaign_id || '').replace(/\D/g, '');
    const nivel: 'campanha' | 'conta' = it.nivel === 'conta' ? 'conta' : 'campanha';
    const chave = `${customerId}|${campaignId}|${it.tipo}|${it.id}`;
    try {
      const acc = await findConnectedAccount(customerId);
      if (!acc) throw new Error('conta não conectada');
      if (await contaEstaSuspensa(customerId)) throw new Error('esta conta está suspensa no Google — conta suspensa não aceita alteração');
      const rn = await excluirPosicionamento(acc, { tipo: String(it.tipo), id: String(it.id), nivel, campaignId });
      // Mesmo registro da tela de canais/robô (upfiy_exclusions). Na campanha, o motivo guarda o id para a tela marcar só ela.
      const motivo = nivel === 'campanha' ? `posicionamentos campanha ${campaignId}: só gastou` : 'posicionamentos conta: só gastou';
      await d1Query(
        'INSERT INTO upfiy_exclusions (customer_id, placement, type, name, reason, resource_name) VALUES (?, ?, ?, ?, ?, ?)',
        [customerId, String(it.id), String(it.tipo), String(it.nome || '').slice(0, 120), motivo, rn]
      );
      resultados.push({ chave, ok: true });
    } catch (err: any) {
      const msg = String(err.message || err);
      if (/already exists|duplicate|DUPLICATE/i.test(msg)) resultados.push({ chave, ok: true, nota: 'já estava excluído' });
      else resultados.push({ chave, ok: false, erro: msg.slice(0, 200) });
    }
  }
  return NextResponse.json({ resultados });
}
