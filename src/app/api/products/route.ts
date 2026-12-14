import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/supabase';
import { d1Query } from '@/lib/d1';
import {
  listarProdutos, gravarProductList, limparCacheProdutos, acharColisoes, tipoToken, limparDominio,
  type Produto, type Etapa,
} from '@/lib/produtos';
import { chaveConfig } from '@/lib/produto-config';
import { chaveDespesas } from '@/lib/produto-despesas';
import { lerOcultos, marcarOculto } from '@/lib/dash-ocultos';

// Produtos — cadastro por tela. As tabelas upfiy_products/upfiy_product_tokens
// são a fonte da verdade; a cada alteração o PRODUCT_LIST que o Worker lê é
// regerado (gravarProductList), e o Worker enxerga em até 60s, sem deploy.
//
// O "id" que as telas usam continua sendo o NOME do produto: é o que o Worker
// grava em purchases.product_name e o que todo filtro compara. Por isso o nome
// não muda depois de criado (o que muda é o "label", o nome de exibição).

const ETAPAS: Etapa[] = ['front', 'order_bump', 'upsell', 'downsell'];
const ROTULO: Record<Etapa, string> = { front: '', order_bump: 'bump', upsell: 'upsell', downsell: 'downsell' };

function paraTela(p: Produto) {
  return {
    id: p.name, name: p.label || p.name, key: p.name, short_label: ROTULO[p.kind] || '',
    kind: p.kind, position: p.position, active: p.active, cpa_target: p.cpaTarget,
    ga4_property_id: p.ga4PropertyId, vturb_players: p.vturbPlayers,
    tokens: p.tokens, created_at: null,
  };
}

/** Normaliza o que a pessoa colou: domínio limpo, resto só aparado. */
// Domínios das plataformas de pagamento: colar o LINK DO CHECKOUT inteiro vira o código do
// checkout (o trecho que identifica o produto), nunca o domínio — "pay.kirvano.com" é o
// mesmo para todos os produtos e colidiria.
const HOSTS_CHECKOUT = /(kirvano|kiwify|hotmart|monetizze|braip|eduzz|perfectpay|centerpag|cartpanda|ticto|greenn|lastlink|pepper|payt|appmax|yampi|doppus|mercadopago|pagseguro|stripe|whop)\./i;
function codigoDoCheckout(url: string): string | null {
  try {
    const u = new URL(/^[a-z]+:\/\//i.test(url) ? url : `https://${url}`);
    if (!HOSTS_CHECKOUT.test(u.hostname)) return null;
    // Kirvano: pay.kirvano.com/<uuid> · PerfectPay: go.perfectpay.com.br/PPU38CQGE8K · Hotmart: pay.hotmart.com/A12345678X?…
    const partes = u.pathname.split('/').filter(Boolean).filter((p) => !/^(o|checkout|pay|c|p|v|order)$/i.test(p));
    const code = partes.pop() || u.searchParams.get('product') || u.searchParams.get('offer') || '';
    return code.length >= 4 ? code : null;
  } catch { return null; }
}
function normalizarToken(bruto: string): string {
  const t = String(bruto || '').trim();
  if (!t || t.startsWith('re:')) return t;
  const pareceUrl = /^[a-z]+:\/\//i.test(t) || /^www\./i.test(t) || (/\.[a-z]{2,}(\/|$)/i.test(t) && !/\s/.test(t));
  if (!pareceUrl) return t;
  return codigoDoCheckout(t) || limparDominio(t);
}

export async function GET(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  try {
    const sp = new URL(request.url).searchParams;
    const [todos, ocultos] = await Promise.all([listarProdutos(sp.get('all') === '1'), lerOcultos()]);
    // hidden = oculto só no menu (dash-ocultos.ts); o produto segue ativo no rastreio.
    return NextResponse.json({ products: todos.map((p) => ({ ...paraTela(p), hidden: ocultos.includes(p.name) })) });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}

/**
 * POST { action }
 *  - create       { name, kind?, tokens?: string[] }
 *  - add_tokens   { product, tokens: string[] }      (confere colisão antes)
 *  - remove_token { product, token_id }
 *  - update       { product, label?, kind?, cpa_target?, ga4_property_id?, vturb_players?, active? }
 *  - check        { product?, tokens: string[] }     (só confere colisão, não grava)
 *  - ocultar      { product, oculto: boolean }       (só tira/volta o dashboard do menu; não mexe no rastreio)
 */
export async function POST(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const b = await request.json().catch(() => ({}));
  const action = String(b.action || (b.name && !b.product ? 'create' : ''));

  try {
    const produtos = await listarProdutos(true);
    const dono = b.product ? produtos.find((p) => p.name === String(b.product)) : null;

    // Confere uma leva de tokens contra os OUTROS produtos e entre si.
    const conferir = (brutos: unknown, donoNome: string) => {
      const vistos = new Set<string>();
      const limpos: string[] = [];
      const problemas: { token: string; motivo: string }[] = [];
      for (const bruto of Array.isArray(brutos) ? brutos : []) {
        const t = normalizarToken(String(bruto));
        if (!t) continue;
        const k = t.toLowerCase();
        if (vistos.has(k)) continue;
        vistos.add(k);
        if (t.length < 4 && !t.startsWith('re:')) { problemas.push({ token: t, motivo: 'curto demais (mín. 4 caracteres) — casaria com quase tudo' }); continue; }
        if (t.startsWith('re:')) { try { new RegExp(t.slice(3)); } catch { problemas.push({ token: t, motivo: 'regex inválida' }); continue; } }
        const col = acharColisoes(t, donoNome, produtos);
        if (col.length) {
          const c = col[0];
          const como = c.how === 'igual' ? 'já é de' : c.how === 'contido' ? `está dentro de "${c.token}", de` : `contém "${c.token}", de`;
          problemas.push({ token: t, motivo: `${como} ${c.product}` });
          continue;
        }
        limpos.push(t);
      }
      return { limpos, problemas };
    };

    if (action === 'check') {
      return NextResponse.json(conferir(b.tokens, dono?.name || '__novo__'));
    }

    // Ordem da árvore de produtos: { order: [nome, nome, ...] } — a posição vira o índice na lista.
    // Quem não veio na lista fica depois, na ordem em que já estava. Vendas e identificadores não mudam.
    if (action === 'reorder') {
      const pedida: string[] = Array.isArray(b.order) ? b.order.map(String) : [];
      const conhecidos = new Map(produtos.map((p) => [p.name, p]));
      const desconhecido = pedida.find((n) => !conhecidos.has(n));
      if (desconhecido) return NextResponse.json({ error: `Produto "${desconhecido}" não existe.` }, { status: 400 });
      const vistos = new Set<string>();
      const ordem = [
        ...pedida.filter((n) => (vistos.has(n) ? false : (vistos.add(n), true))),
        ...produtos.filter((p) => !vistos.has(p.name)).sort((a, c) => a.position - c.position).map((p) => p.name),
      ];
      const ids = ordem.map((n) => conhecidos.get(n)!.id);
      if (!ids.length) return NextResponse.json({ error: 'Lista vazia.' }, { status: 400 });
      const casos = ids.map(() => 'WHEN ? THEN ?').join(' ');
      await d1Query(
        `UPDATE upfiy_products SET position = CASE id ${casos} END, updated_at = CURRENT_TIMESTAMP WHERE id IN (${ids.map(() => '?').join(',')})`,
        [...ids.flatMap((id, i) => [id, i]), ...ids],
      );
      limparCacheProdutos();
      return NextResponse.json({ ok: true, lista: await gravarProductList() });
    }

    if (action === 'create') {
      const name = String(b.name || '').trim();
      if (name.length < 3) return NextResponse.json({ error: 'Nome do produto muito curto' }, { status: 400 });
      if (produtos.some((p) => p.name.toLowerCase() === name.toLowerCase())) {
        return NextResponse.json({ error: 'Já existe um produto com esse nome' }, { status: 409 });
      }
      const kind = ETAPAS.includes(b.kind) ? (b.kind as Etapa) : 'front';
      // O próprio NOME também é token para o Worker: confere colisão dele.
      const nomeColide = acharColisoes(name, name, produtos);
      if (nomeColide.length) {
        return NextResponse.json({ error: `O nome colide com "${nomeColide[0].token}", do produto ${nomeColide[0].product}. Use um nome mais específico.` }, { status: 409 });
      }
      const { limpos, problemas } = conferir(b.tokens, name);
      if (problemas.length) return NextResponse.json({ error: 'Há identificadores em conflito', problemas }, { status: 409 });
      const pos = produtos.reduce((m, p) => Math.max(m, p.position), -1) + 1;
      await d1Query('INSERT INTO upfiy_products (name, label, kind, position) VALUES (?, ?, ?, ?)', [name, name, kind, pos]);
      const id = (await d1Query('SELECT id FROM upfiy_products WHERE name = ?', [name]))[0]?.id;
      for (const t of limpos) {
        await d1Query('INSERT INTO upfiy_product_tokens (product_id, token, type) VALUES (?, ?, ?)', [id, t, tipoToken(t)]);
      }
      const r = await gravarProductList();
      const novo = (await listarProdutos(true)).find((p) => p.name === name)!;
      return NextResponse.json({ ok: true, product: paraTela(novo), lista: r });
    }

    if (!dono) return NextResponse.json({ error: 'Produto não encontrado' }, { status: 404 });

    if (action === 'add_tokens') {
      const { limpos, problemas } = conferir(b.tokens, dono.name);
      const jaTem = new Set(dono.tokens.map((t) => t.token.toLowerCase()));
      const novos = limpos.filter((t) => !jaTem.has(t.toLowerCase()));
      // O que veio colado já estava no produto (ex.: link do checkout cujo código já foi cadastrado) — a tela avisa.
      const repetidos = limpos.filter((t) => jaTem.has(t.toLowerCase()));
      for (const t of novos) {
        await d1Query('INSERT INTO upfiy_product_tokens (product_id, token, type) VALUES (?, ?, ?)', [dono.id, t, tipoToken(t)]);
      }
      const r = novos.length ? await gravarProductList() : null;
      return NextResponse.json({ ok: true, adicionados: novos, repetidos, problemas, lista: r });
    }

    if (action === 'remove_token') {
      const tid = Number(b.token_id);
      if (!dono.tokens.some((t) => t.id === tid)) return NextResponse.json({ error: 'Identificador não é deste produto' }, { status: 404 });
      await d1Query('DELETE FROM upfiy_product_tokens WHERE id = ? AND product_id = ?', [tid, dono.id]);
      return NextResponse.json({ ok: true, lista: await gravarProductList() });
    }

    if (action === 'ocultar') {
      const nome = String(b.product || '');
      if (!(await listarProdutos(true)).some((p) => p.name === nome)) return NextResponse.json({ error: 'Produto não encontrado' }, { status: 404 });
      return NextResponse.json({ ok: true, ocultos: await marcarOculto(nome, !!b.oculto) });
    }

    if (action === 'update') {
      const sets: string[] = []; const params: unknown[] = [];
      if (typeof b.label === 'string' && b.label.trim()) { sets.push('label = ?'); params.push(b.label.trim()); }
      if (ETAPAS.includes(b.kind)) { sets.push('kind = ?'); params.push(b.kind); }
      if ('cpa_target' in b) { const v = Number(b.cpa_target); sets.push('cpa_target = ?'); params.push(Number.isFinite(v) && v > 0 ? v : null); }
      if ('ga4_property_id' in b) { sets.push('ga4_property_id = ?'); params.push(String(b.ga4_property_id || '').replace(/\D/g, '') || null); }
      if ('vturb_players' in b) { sets.push('vturb_players = ?'); params.push(JSON.stringify(Array.isArray(b.vturb_players) ? b.vturb_players.map(String) : [])); }
      if ('active' in b) { sets.push('active = ?'); params.push(b.active ? 1 : 0); }
      if (!sets.length) return NextResponse.json({ error: 'Nada para alterar' }, { status: 400 });
      await d1Query(`UPDATE upfiy_products SET ${sets.join(', ')}, updated_at = CURRENT_TIMESTAMP WHERE id = ?`, [...params, dono.id]);
      limparCacheProdutos();
      // etapa e ativo mudam o que o Worker enxerga; meta de CPA/GA4/VSL não.
      const mexeNoWorker = ETAPAS.includes(b.kind) || 'active' in b;
      return NextResponse.json({ ok: true, lista: mexeNoWorker ? await gravarProductList() : null });
    }

    if (action === 'delete') {
      // Vendas (purchases) e eventos NÃO são tocados — dado de cliente fica no histórico.
      // Saiem de circulação: o produto, os identificadores, a config do painel, as
      // despesas e a entrada dele no mapa de GTM. O Worker é regerado (PRODUCT_LIST).
      const vendas = Number((await d1Query('SELECT COUNT(*) AS n FROM purchases WHERE product_name = ?', [dono.name]))[0]?.n || 0);
      await d1Query('DELETE FROM upfiy_product_tokens WHERE product_id = ?', [dono.id]);
      await d1Query('DELETE FROM upfiy_products WHERE id = ?', [dono.id]);
      await d1Query('DELETE FROM kv_config WHERE key IN (?, ?)', [chaveConfig(dono.name), chaveDespesas(dono.name)]);
      const gtmRow = await d1Query("SELECT value FROM kv_config WHERE key = 'PRODUCT_GTM_MAP'");
      try {
        const arr = JSON.parse(String(gtmRow[0]?.value || '[]'));
        if (Array.isArray(arr) && arr.some((g) => g && g.product === dono.name)) {
          await d1Query("INSERT OR REPLACE INTO kv_config (key, value, updated_at) VALUES ('PRODUCT_GTM_MAP', ?, CURRENT_TIMESTAMP)",
            [JSON.stringify(arr.filter((g) => g && g.product !== dono.name))]);
        }
      } catch { /* mapa ilegível: não bloqueia a exclusão */ }
      limparCacheProdutos();
      return NextResponse.json({ ok: true, vendasMantidas: vendas, lista: await gravarProductList() });
    }

    return NextResponse.json({ error: 'Ação desconhecida' }, { status: 400 });
  } catch (err: any) {
    limparCacheProdutos();
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}

// DELETE via método HTTP fica desligado de propósito: a exclusão passa pelo
// POST { action: 'delete' }, que apaga o produto mas mantém as vendas no histórico.
export async function DELETE() {
  return NextResponse.json({ error: "Exclusão pelo método DELETE não é suportada. Use POST com { action: 'delete', product }." }, { status: 409 });
}
