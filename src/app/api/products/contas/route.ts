import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/supabase';
import { d1Query } from '@/lib/d1';
import { acharProduto, campanhasDoProduto, lerProduto } from '@/lib/produtos';
import { hierarquiaDeContas, papelDaConta } from '@/lib/hierarquia-contas';
import { etiquetarProduto, listarContas } from '@/lib/tiktok-ads-d1';
import { estadoTagNativa } from '@/lib/tag-nativa';

/**
 * Contas do Google Ads deste produto.
 *
 * "Ligada ao produto" tem duas origens, e mostramos as duas:
 *  - etiqueta: o nome do produto está em google_ads_accounts.products. É o que o Worker usa para escolher a
 *    conta que recebe a conversão quando não dá para saber pela campanha da venda;
 *  - campanhas: a conta tem campanhas ligadas a este produto (regra única: criarResolvedorDeProduto).
 * Ligar/desligar mexe SÓ na etiqueta. Não cria conta, não troca conversão, não mexe em campanha.
 * É a mesma ligação usada pelo Geral (várias contas de uma vez: customer_ids) e lida pelo painel do produto.
 * Conta ligada que perdeu o login (sem refresh_token) continua na lista, marcada como desconectada.
 */
function idFormatado(id: string) {
  const d = String(id || '').replace(/\D/g, '');
  return d.length === 10 ? `${d.slice(0, 3)}-${d.slice(3, 6)}-${d.slice(6)}` : d;
}
function lerTags(v: unknown): string[] {
  try { const l = JSON.parse(String(v || '[]')); return Array.isArray(l) ? l.map(String) : []; } catch { return []; }
}

export async function GET(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const produto = await acharProduto(lerProduto(new URL(request.url).searchParams));
  if (!produto) return NextResponse.json({ error: 'Produto não encontrado.' }, { status: 404 });

  const [contas, camps, gastos, rodando] = await Promise.all([
    d1Query(
      `SELECT a.id, a.label, a.customer_id, a.login_customer_id, a.created_at, a.enabled, a.conversion_action_id, a.google_email, a.last_error, a.products, s.account_status,
              a.refresh_token IS NOT NULL AS conectada
       FROM google_ads_accounts a LEFT JOIN ads_account_status s ON s.customer_id = a.customer_id
       ORDER BY a.label`
    ),
    campanhasDoProduto(produto.name),
    d1Query("SELECT customer_id, SUM(cost) AS c FROM upfiy_campaign_daily WHERE date >= date('now', '-30 days') GROUP BY customer_id"),
    // Campanha ativa ou pausada de QUALQUER produto: a conta não está livre (mesma regra de lib/fila-do-dia.ts).
    d1Query("SELECT customer_id, COUNT(*) AS n FROM upfiy_campaign_meta WHERE status IN ('ENABLED', 'PAUSED') GROUP BY customer_id"),
  ]);
  const nCamp = new Map<string, number>();
  for (const c of camps) nCamp.set(c.customerId, (nCamp.get(c.customerId) || 0) + 1);
  const gasto = new Map(gastos.map((g) => [String(g.customer_id), Number(g.c) || 0]));
  const nRodando = new Map(rodando.map((r) => [String(r.customer_id), Number(r.n) || 0]));
  // Conta principal e subcontas: sai das linhas já lidas (regra em lib/hierarquia-contas.ts).
  const hierarquia = hierarquiaDeContas(contas);
  // Tag nativa de compra + META COMPRA (leitura guardada em upfiy_tag_nativa; null = conta ainda não conferida).
  const tagNativa = await estadoTagNativa([]);

  const lista = contas.map((r) => {
    const tags = lerTags(r.products);
    const cid = String(r.customer_id);
    const marcada = tags.some((t) => t.trim().toLowerCase() === produto.name.trim().toLowerCase());
    return {
      id: Number(r.id), customerId: cid, conta: idFormatado(cid), nome: r.label || `Conta ${idFormatado(cid)}`,
      ativa: Number(r.enabled) === 1, conectada: Number(r.conectada) === 1, status: r.account_status ? String(r.account_status) : null,
      suspensa: ['SUSPENDED', 'CANCELED', 'CLOSED'].includes(String(r.account_status || '')),
      temAcaoDeConversao: !!r.conversion_action_id, temTagNativa: tagNativa.has(cid) ? tagNativa.get(cid)! : null, email: r.google_email ? String(r.google_email) : null,
      erro: r.last_error ? String(r.last_error).slice(0, 160) : null,
      marcada, campanhasDoProduto: nCamp.get(cid) || 0, outrasEtiquetas: tags.filter((t) => t.trim().toLowerCase() !== produto.name.trim().toLowerCase()),
      gasto30d: gasto.get(cid) || 0, campanhasRodando: nRodando.get(cid) || 0,
      mcc: r.login_customer_id ? idFormatado(String(r.login_customer_id)) : null,
      criadaEm: r.created_at ? String(r.created_at) : null,
      papel: papelDaConta(hierarquia, cid),
    };
  });
  const doProduto = lista.filter((c) => c.marcada || c.campanhasDoProduto > 0);
  // Contas do TikTok: ligação só por etiqueta (upfiy_tiktok_accounts.products).
  const alvoTk = produto.name.trim().toLowerCase();
  const tiktok = (await listarContas(false)).map((a) => ({
    id: a.id, nome: a.name, moeda: a.currency, ativa: a.enabled, erro: a.lastError,
    marcada: a.products.some((p) => p.trim().toLowerCase() === alvoTk),
    outrasEtiquetas: a.products.filter((p) => p.trim().toLowerCase() !== alvoTk),
  }));
  return NextResponse.json({
    produto: produto.name,
    ligadas: doProduto.sort((a, b) => b.gasto30d - a.gasto30d),
    outras: lista.filter((c) => c.conectada && !c.marcada && c.campanhasDoProduto === 0).sort((a, b) => a.nome.localeCompare(b.nome)),
    tiktok: { ligadas: tiktok.filter((t) => t.marcada), outras: tiktok.filter((t) => !t.marcada) },
  });
}

export async function POST(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const body = await request.json().catch(() => ({}));
  const produto = await acharProduto(String(body.product || ''));
  if (!produto) return NextResponse.json({ error: 'Produto não encontrado.' }, { status: 404 });
  const ligar = body.ligar === true;
  if (body.plataforma === 'tiktok') return ligarTikTok(produto.name, String(body.advertiser_id || ''), ligar);
  // Uma conta (customer_id) ou várias de uma vez (customer_ids) — o Geral liga em lote.
  const ids = [...new Set((Array.isArray(body.customer_ids) ? body.customer_ids : [body.customer_id]).map((x: unknown) => String(x || '').replace(/\D/g, '')).filter(Boolean))].slice(0, 200) as string[];
  if (!ids.length) return NextResponse.json({ error: 'Escolha pelo menos uma conta.' }, { status: 400 });

  const alvo = produto.name.trim().toLowerCase();
  let alteradas = 0;
  let etiquetas: string[] = [];
  const naoAchei: string[] = [];
  for (const cid of ids) {
    // Ligar e desligar valem também para conta que perdeu o login: o gasto que ela já fez precisa cair no produto certo.
    const linha = await d1Query('SELECT id, products FROM google_ads_accounts WHERE customer_id = ? LIMIT 1', [cid]);
    if (!linha[0]) { naoAchei.push(cid); continue; }
    const atuais = lerTags(linha[0].products);
    const resto = atuais.filter((t) => t.trim().toLowerCase() !== alvo);
    etiquetas = ligar ? [...resto, produto.name] : resto;
    if (JSON.stringify(etiquetas) !== JSON.stringify(atuais)) {
      await d1Query('UPDATE google_ads_accounts SET products = ? WHERE id = ?', [JSON.stringify(etiquetas), Number(linha[0].id)]);
      alteradas += 1;
    }
  }
  if (naoAchei.length === ids.length) return NextResponse.json({ error: 'Conta não encontrada.' }, { status: 404 });
  return NextResponse.json({ ok: true, etiquetas, alteradas, naoAchei });
}

async function ligarTikTok(produto: string, advertiserId: string, ligar: boolean) {
  const id = advertiserId.replace(/\D/g, '');
  if (!id) return NextResponse.json({ error: 'Escolha a conta do TikTok.' }, { status: 400 });
  const etiquetas = await etiquetarProduto(id, produto, ligar);
  if (!etiquetas) return NextResponse.json({ error: 'Conta do TikTok não encontrada.' }, { status: 404 });
  return NextResponse.json({ ok: true, etiquetas });
}
