import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/supabase';
import { d1Query } from '@/lib/d1';
import { listarProdutos } from '@/lib/produtos';
import { hierarquiaDeContas, papelDaConta } from '@/lib/hierarquia-contas';

/**
 * Grade produto × conta do Google Ads, para o DASH GERAL: mostra de uma vez quais contas trabalham
 * para quais produtos. Duas fontes, as mesmas do painel do produto:
 *  - etiqueta (google_ads_accounts.products) — ligar/desligar mexe só nisso, via POST /api/products/contas;
 *  - campanhas ligadas ao produto (upfiy_campaign_settings) — só leitura, é o que o gasto usa.
 */
function idFormatado(id: string) {
  const d = String(id || '').replace(/\D/g, '');
  return d.length === 10 ? `${d.slice(0, 3)}-${d.slice(3, 6)}-${d.slice(6)}` : d;
}

export async function GET(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  // Envio real: o log de conversões guarda a conta no texto ("ok (Data Manager) · conta 8421170235"). Última venda enviada e quantas em 30 dias.
  const envios = await d1Query(
    `SELECT substr(detail, instr(detail, 'conta ') + 6, 10) AS cid, COUNT(*) AS n, MAX(created_at) AS ultima FROM conversions_log
     WHERE destination = 'google_ads' AND status = 'sent' AND instr(detail, 'conta ') > 0 AND created_at > datetime('now', '-30 days') GROUP BY cid`
  ).catch(() => [] as any[]);
  const envio = new Map(envios.map((e) => [String(e.cid), { n: Number(e.n) || 0, ultima: e.ultima ? String(e.ultima).replace(' ', 'T') + 'Z' : null }]));
  const [contas, camps, gastos, produtos] = await Promise.all([
    d1Query(
      // Conta que perdeu o login também vem (marcada): o gasto que ela já fez precisa de produto para entrar na conta certa.
      `SELECT a.id, a.customer_id, a.label, a.login_customer_id, a.enabled, a.conversion_action_id, a.products, a.google_email, a.created_at, s.account_status,
              (a.refresh_token IS NOT NULL AND a.refresh_token != '') AS com_login
       FROM google_ads_accounts a LEFT JOIN ads_account_status s ON s.customer_id = a.customer_id
       ORDER BY a.label`
    ),
    d1Query("SELECT customer_id, product_name, COUNT(*) AS n FROM upfiy_campaign_settings WHERE product_name IS NOT NULL AND product_name <> '' GROUP BY 1, 2"),
    d1Query("SELECT customer_id, SUM(cost) AS c FROM upfiy_campaign_daily WHERE date >= date('now', '-30 days') GROUP BY customer_id"),
    listarProdutos(false),
  ]);
  const gasto = new Map(gastos.map((g) => [String(g.customer_id), Number(g.c) || 0]));
  const nCamp = new Map(camps.map((c) => [`${c.customer_id}|${c.product_name}`, Number(c.n) || 0]));
  const principais = produtos.filter((p) => p.kind === 'front').map((p) => p.name);
  // Conta principal e subcontas: sai das linhas já lidas (regra em lib/hierarquia-contas.ts).
  const hierarquia = hierarquiaDeContas(contas);

  const linhas = contas.map((r) => {
    let tags: string[] = [];
    try { tags = JSON.parse(String(r.products || '[]')); } catch { tags = []; }
    const cid = String(r.customer_id);
    const baixo = new Set(tags.map((t) => String(t).trim().toLowerCase()));
    return {
      id: Number(r.id), customerId: cid, conta: idFormatado(cid), nome: r.label || `Conta ${idFormatado(cid)}`, email: r.google_email ? String(r.google_email) : null,
      // Sem login o painel não age na conta: na grade ela fica junto das suspensas (fora das "ativas"), com o selo próprio.
      ativa: Number(r.enabled) === 1, desconectada: Number(r.com_login) !== 1,
      suspensa: ['SUSPENDED', 'CANCELED', 'CLOSED'].includes(String(r.account_status || '')) || Number(r.com_login) !== 1,
      temAcaoDeConversao: !!r.conversion_action_id, gasto30d: gasto.get(cid) || 0,
      // ligada por etiqueta na conta OU por campanhas já ligadas a um produto (as duas formas contam)
      produtosLigados: [...new Set([...tags.map((t) => String(t)).filter(Boolean), ...camps.filter((c) => String(c.customer_id) === cid).map((c) => String(c.product_name))])],
      enviadas30d: envio.get(cid)?.n || 0, ultimoEnvio: envio.get(cid)?.ultima || null,
      porProduto: Object.fromEntries(principais.map((p) => [p, { etiqueta: baixo.has(p.trim().toLowerCase()), campanhas: nCamp.get(`${cid}|${p}`) || 0 }])),
      semProduto: !tags.length && !camps.some((c) => String(c.customer_id) === cid),
      criadaEm: r.created_at ? String(r.created_at) : null,
      papel: papelDaConta(hierarquia, cid),
    };
  }).sort((a, b) => Number(a.suspensa) - Number(b.suspensa) || b.gasto30d - a.gasto30d);

  // "sem produto" que pede ação = conta viva. Suspensa sem produto não entra na conta do aviso.
  return NextResponse.json({ produtos: principais, contas: linhas, semProduto: linhas.filter((l) => l.semProduto && !l.suspensa).length });
}
