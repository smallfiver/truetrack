import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/supabase';
import { d1Query } from '@/lib/d1';
import { acharProduto, contasDoProduto } from '@/lib/produtos';
import { listLiveAccounts } from '@/lib/google-ads-d1';
import { estadoTagNativa } from '@/lib/tag-nativa';

// Checklist de onboarding do produto — junta em uma tela só o que hoje só se
// descobre espalhado (Produtos, Contas do Google, WhatsApp de alerta): cada
// passo consultado ao vivo no banco, nada guardado à parte, então nunca fica
// desatualizado.
export async function GET(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const nome = new URL(request.url).searchParams.get('product') || '';
  const produto = await acharProduto(nome);
  if (!produto) return NextResponse.json({ error: 'Produto não encontrado.' }, { status: 404 });

  const passos: { chave: string; titulo: string; ok: boolean; detalhe: string }[] = [];

  // Igual UTMify (09/11/2026): identificador não é mais passo. A URL de webhook do produto já diz de quem é a venda,
  // e o domínio o script cadastra sozinho. Identificador virou opcional (juntar nomes diferentes de plataforma).

  // 1) Rastreamento capturando venda de verdade (proxy: venda nos últimos 30 dias) —
  // não prova por si só que o script está na página, mas prova que, se está, está funcionando.
  // (As vendas e as contas do passo 3 não dependem uma da outra: saem juntas, cada ida ao D1 custa ~0,2 s.)
  const [vendas30, contasSet] = await Promise.all([
    d1Query(
      "SELECT COUNT(*) AS n FROM purchases WHERE product_name = ? AND created_at >= datetime('now', '-30 days')",
      [produto.name],
    ),
    contasDoProduto(produto.name),
  ]);
  const nVendas30 = Number(vendas30[0]?.n || 0);
  passos.push({
    chave: 'script',
    titulo: 'Rastreamento capturando venda',
    ok: nVendas30 > 0,
    detalhe: nVendas30 > 0
      ? `${nVendas30} venda(s) rastreada(s) nos últimos 30 dias.`
      : 'Nenhuma venda rastreada ainda — confira se o script está publicado na página (aba Integrações).',
  });

  // 3) Conta(s) do Google Ads ligada(s) e ativa(s)
  const contasIds = [...contasSet];
  const contasInfo = contasIds.length
    ? await d1Query(
        `SELECT customer_id, label, google_email, enabled, refresh_token, conversion_action_id ` +
          `FROM google_ads_accounts WHERE customer_id IN (${contasIds.map(() => '?').join(',')})`,
        contasIds,
      )
    : [];
  const conectadas = contasInfo.filter((c) => c.refresh_token && Number(c.enabled) === 1);
  passos.push({
    chave: 'conta',
    titulo: 'Conta do Google Ads conectada e ativa',
    ok: conectadas.length > 0,
    detalhe: conectadas.length
      ? `${conectadas.length} conta(s) ativa(s): ${conectadas.map((c) => c.label || c.customer_id).join(', ')}.`
      : 'Nenhuma conta do Google Ads ligada a este produto ainda.',
  });

  // 4) Tag NATIVA de compra + meta "META COMPRA" em cada conta ligada (a TAG TrueTrack não é mais exigida nem criada: 16/11/2026).
  // Lê a situação guardada; conta nunca conferida é lida no Google na hora (até 10 por vez).
  const comAcao = conectadas.filter((c) => c.conversion_action_id); // destino do envio de vendas: usado só no passo 5 (termos)
  const idsConectadas = new Set(conectadas.map((c) => String(c.customer_id)));
  const vivas = conectadas.length ? (await listLiveAccounts()).filter((a: any) => idsConectadas.has(String(a.customerId))) : [];
  const tagNativa = vivas.length ? await estadoTagNativa(vivas, { lerFaltando: 10 }) : new Map<string, boolean>();
  const semNativa = conectadas.filter((c) => tagNativa.get(String(c.customer_id)) !== true);
  passos.push({
    chave: 'acao',
    titulo: 'Tag nativa de compra + META COMPRA',
    ok: conectadas.length > 0 && semNativa.length === 0,
    detalhe: !conectadas.length
      ? 'Sem conta conectada ainda.'
      : !semNativa.length
        ? 'Todas as contas têm a tag nativa de compra com a meta "META COMPRA".'
        : `${semNativa.length} de ${conectadas.length} conta(s) sem tag nativa + META COMPRA (ou não conferidas): ${semNativa.map((c) => c.label || c.customer_id).join(', ')}.`,
  });

  // 5) Termos de Conversões Otimizadas aceitos (única correção manual, direto no Google Ads)
  // O último envio de cada conta: a MESMA busca de antes (mesmo filtro, mesma ordem, LIMIT 1), só que para todas as contas
  // numa ida só ao D1 — antes era uma ida por conta, em fila. Lotes de 90 contas (o D1 aceita no máx. 100 parâmetros).
  const pendentesTermos: string[] = [];
  const ultimaDe = new Map<string, { status: unknown; detail: unknown }>();
  for (let i = 0; i < comAcao.length; i += 90) {
    const lote = comAcao.slice(i, i + 90);
    const linhas = await d1Query(
      `SELECT a.conta, l.status, l.detail FROM (SELECT column1 AS conta FROM (VALUES ${lote.map(() => '(?)').join(',')})) a
       JOIN conversions_log l ON l.id = (
         SELECT u.id FROM conversions_log u WHERE u.destination = 'google_ads' AND u.detail LIKE '%' || a.conta || '%'
         ORDER BY u.created_at DESC LIMIT 1)`,
      lote.map((c) => String(c.customer_id)),
    );
    for (const l of linhas) ultimaDe.set(String(l.conta), l as { status: unknown; detail: unknown });
  }
  for (const c of comAcao) {
    const u = ultimaDe.get(String(c.customer_id));
    if (u && u.status === 'error' && String(u.detail || '').includes('termos de Conversoes Otimizadas')) {
      pendentesTermos.push(String(c.label || c.customer_id));
    }
  }
  passos.push({
    chave: 'termos',
    titulo: 'Termos de Conversões Otimizadas aceitos',
    ok: comAcao.length > 0 && pendentesTermos.length === 0,
    detalhe: !comAcao.length
      ? 'Sem ação de conversão criada ainda.'
      : pendentesTermos.length
        ? `Pendente em: ${pendentesTermos.join(', ')}. Só dá pra aceitar entrando na conta no Google Ads.`
        : 'Aceitos em todas as contas com ação configurada.',
  });

  const prontos = passos.filter((p) => p.ok).length;
  return NextResponse.json({ produto: produto.label, passos, prontos, total: passos.length });
}
