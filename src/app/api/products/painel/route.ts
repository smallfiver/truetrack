import { chaveConfig, normalizarConfig } from '@/lib/produto-config';
import { lerDespesas } from '@/lib/produto-despesas';
import { NextRequest, NextResponse, after } from 'next/server';
import { subDays, format, parseISO } from 'date-fns';
import { getUserFromRequest } from '@/lib/supabase';
import { d1Query } from '@/lib/d1';
import { cacheGet, cacheSet } from '@/lib/cache';
import { lerPeriodo } from '@/lib/periodo';
import { acharProduto, lerProduto, hostsDoProduto, listarProdutos, produtoDoHost } from '@/lib/produtos';
import { criarResolvedorDeProduto } from '@/lib/google-ads-d1';
import { taxasDasPlataformas, sqlFracaoDaTaxa } from '@/lib/taxas-plataforma';
import { type TikTokAccountRow } from '@/lib/tiktok-ads-d1';
import { tiktokDoProduto, type CampanhaTikTokBrl } from '@/lib/tiktok-leitura';
import { sincronizadoEm, sincronizarVelhas } from '@/lib/tiktok-sync';
import { compras, montarFunil, ms, type Compra } from '@/lib/funil-produto';
import { lerFiltros, temFiltro, sqlFiltros } from '@/lib/filtros-resumo';

// PAINEL DO PRODUTO — tudo de um produto numa chamada só.
//
// Definições (as mesmas em todo o painel):
//   venda        = compra aprovada do PRÓPRIO produto (front)
//   vendido junto = order bump / upsell / downsell que saiu no MESMO pedido de uma
//                  venda deste produto (mesmo order_id; na PerfectPay, que não repete
//                  o order_id, mesmo e-mail em até 30 min). Um bump não tem "pai"
//                  fixo — o mesmo bump sai com vários produtos — então o vínculo é
//                  por pedido, nunca por cadastro.
//   receita      = vendas + vendido junto
//   CPA / ROAS   = SÓ sobre as vendas das campanhas cujo gasto conhecemos. O gasto
//                  vem apenas das contas conectadas; a receita vem de todas. Dividir
//                  um pelo outro daria um CPA bonito e falso. A "cobertura" diz
//                  quantas vendas entraram nessa conta.
//   gasto        = campanhas ligadas ao produto (regra única: criarResolvedorDeProduto)
//   lucro        = receita − taxa da plataforma − reembolso − gasto

// Regras de venda / vendido junto: src/lib/funil-produto.ts (o TikTok usa a mesma).
const FOLGA_FIM_MS = 24 * 3600_000;
const diaBrt = (sqliteUtc: string) => new Date(ms(sqliteUtc) - 3 * 3600_000).toISOString().slice(0, 10);
function lerTags(v: unknown): string[] {
  try { const l = JSON.parse(String(v || '[]')); return Array.isArray(l) ? l.map(String) : []; } catch { return []; }
}

export async function GET(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const sp = new URL(request.url).searchParams;
  const nome = lerProduto(sp);
  if (!nome) return NextResponse.json({ error: 'Informe o produto (product_id).' }, { status: 400 });
  const key = `painel:${user.id}:${request.url}`;
  const hit = cacheGet<any>(key, 15_000);
  if (hit) return NextResponse.json(hit);

  try {
    const produto = await acharProduto(nome);
    if (!produto) return NextResponse.json({ error: 'Produto não cadastrado.' }, { status: 404 });

    const per = lerPeriodo(sp, 30);
    // período anterior, do mesmo tamanho, colado antes
    const antFim = format(subDays(parseISO(per.startDate), 1), 'yyyy-MM-dd');
    const antIni = format(subDays(parseISO(per.startDate), per.days), 'yyyy-MM-dd');
    const antDesde = `${antIni} 03:00:00`;
    const antAte = `${per.startDate} 02:59:59`;
    // folga no fim: pega o upsell/downsell que cai depois da última venda do período
    const ateMais = format(new Date(ms(per.ateUtc) + FOLGA_FIM_MS), "yyyy-MM-dd HH:mm:ss");

    // Plataforma: todas (padrão), google ou tiktok. O TikTok entra só das contas etiquetadas com o produto.
    // Filtros do cartão Resumo (iguais aos da UTMify). Fonte Google/TikTok faz o mesmo que este filtro de plataforma de anúncio;
    // Meta e "Sem campanha" zeram o gasto (o TrueTrack não lê gasto da Meta). Conta deixa só o gasto e as vendas daquela conta.
    const filtros = lerFiltros(sp);
    const comFiltro = temFiltro(filtros);
    const ff = comFiltro ? sqlFiltros(filtros) : { sql: '', params: [] as string[] };
    const platPedida = ['google', 'tiktok'].includes(String(sp.get('plataforma'))) ? String(sp.get('plataforma')) : 'todas';
    const plat = filtros.fonte === 'google' || filtros.fonte === 'tiktok' ? filtros.fonte : filtros.fonte ? 'nenhuma' : platPedida;
    const comGoogle = plat === 'todas' || plat === 'google';
    const vazioTk = { campanhas: [] as CampanhaTikTokBrl[], erros: [] as { conta: string; erro: string }[], contas: [] as TikTokAccountRow[] };
    const daConta = (t: typeof vazioTk) => (filtros.conta ? { ...t, campanhas: t.campanhas.filter((c) => c.accountId === filtros.conta) } : t);
    const [tk, tkAnt] = plat === 'google' || plat === 'nenhuma'
      ? [vazioTk, vazioTk]
      : await Promise.all([tiktokDoProduto(nome, per.startDate, per.endDate), tiktokDoProduto(nome, antIni, antFim)]).then(([a, b]) => [daConta(a), daConta(b)]).catch(() => [vazioTk, vazioTk]);
    // dado do TikTok vem do banco; conta parada há mais de 15 min sincroniza depois da resposta
    if (tk.contas.length) after(() => sincronizarVelhas(tk.contas));

    const hosts = hostsDoProduto(produto);
    const [atuais, anteriores, outrosEventos, gastoDia, gastoAnt, metas, resolvedor, funilPag, taxaRows, statusContas, moedasRows, produtosTodos, contasRows] = await Promise.all([
      compras(per.desdeUtc, ateMais),
      compras(antDesde, antAte),
      d1Query(
        `SELECT event_name AS ev, COUNT(*) AS n, COALESCE(SUM(__BRL__), 0) AS v FROM purchases
         WHERE product_name = ? AND created_at BETWEEN ? AND ?
           AND event_name IN ('refund','chargeback','chargedback','pix_generated','payment_refused','abandoned_checkout','canceled')${ff.sql}
         GROUP BY event_name`,
        [nome, per.desdeUtc, per.ateUtc, ...ff.params]
      ),
      d1Query(
        `SELECT customer_id, campaign_id, date, cost, clicks, impressions, conversions FROM upfiy_campaign_daily WHERE date BETWEEN ? AND ?`,
        [per.startDate, per.endDate]
      ),
      d1Query(`SELECT customer_id, campaign_id, SUM(cost) AS cost FROM upfiy_campaign_daily WHERE date BETWEEN ? AND ? GROUP BY customer_id, campaign_id`, [antIni, antFim]),
      d1Query('SELECT customer_id, campaign_id, account_label, name, status, bidding, budget, primary_status FROM upfiy_campaign_meta'),
      criarResolvedorDeProduto(),
      d1Query(`SELECT hostname, SUM(visitors) AS v, SUM(checkouts) AS c FROM upfiy_page_funnel WHERE date BETWEEN ? AND ? GROUP BY hostname`, [per.startDate, per.endDate]),
      // taxa real da plataforma: a mesma conta do Resumo (comissão do aviso: Kirvano na coluna, PerfectPay no aviso; senão FIN_FEE)
      taxasDasPlataformas().then((t) => d1Query(
        `SELECT SUM(value * (1 - ${sqlFracaoDaTaxa(t)})) AS liquido, SUM(value) AS bruto
         FROM purchases WHERE event_name = 'purchase' AND product_name = ? AND created_at BETWEEN ? AND ?${ff.sql}`,
        [nome, per.desdeUtc, per.ateUtc, ...ff.params]
      )),
      d1Query('SELECT customer_id, account_status FROM ads_account_status'),
      // Moedas em que o produto vende de verdade (não é escolha — vem da venda). Cada linha já converte
      // pra BRL sozinha (__BRL__); isto é só pra mostrar, não pra somar duas vezes.
      d1Query(
        `SELECT COALESCE(NULLIF(currency, ''), 'BRL') AS moeda, COUNT(*) AS n, COALESCE(SUM(value), 0) AS bruto
         FROM purchases WHERE event_name = 'purchase' AND product_name = ? AND created_at BETWEEN ? AND ? GROUP BY 1 ORDER BY n DESC`,
        [nome, per.desdeUtc, per.ateUtc]
      ),
      listarProdutos(),
      // todas as contas cadastradas (com ou sem login válido): a lista de contas do produto não pode esconder nenhuma
      d1Query('SELECT customer_id, label, products, enabled, refresh_token IS NOT NULL AS conectada FROM google_ads_accounts'),
    ]);

    // ── vendas e vendido junto
    const noPeriodo = (c: Compra) => c.created_at <= per.ateUtc;
    // Com filtro: a venda fica se a linha principal passa em conta/fonte/plataforma (o vendido junto herda); Tipo de venda
    // "principal" tira o vendido junto e bump/upsell/downsell passam a contar só os itens daquele tipo.
    const okIds = comFiltro && (filtros.conta || filtros.fonte || filtros.plataforma)
      ? new Set((await d1Query(`SELECT id FROM purchases WHERE event_name = 'purchase' AND product_name = ? AND created_at BETWEEN ? AND ?${sqlFiltros(filtros, false).sql}`,
          [nome, antDesde, ateMais, ...sqlFiltros(filtros, false).params]).catch(() => [] as any[])).map((r) => Number(r.id)))
      : null;
    const filtrarFunil = (f: ReturnType<typeof montarFunil>) => {
      const vs = okIds ? f.vendas.filter((v) => okIds.has(v.id)) : f.vendas;
      const ids = new Set(vs.map((v) => v.id));
      const js = f.junto.filter((j) => ids.has(j.pai));
      if (!filtros.tipo) return { vendas: vs, junto: js };
      if (filtros.tipo === 'front') return { vendas: vs, junto: [] as typeof js };
      return { vendas: js.filter((j) => j.tipo === filtros.tipo) as Compra[], junto: [] as typeof js };
    };
    const F = filtrarFunil(montarFunil(atuais, nome));
    const vendas = F.vendas.filter(noPeriodo);
    const idsVenda = new Set(vendas.map((v) => v.id));
    const junto = F.junto.filter((j) => idsVenda.has(j.pai));
    const FA = filtrarFunil(montarFunil(anteriores, nome));

    const receitaVendas = vendas.reduce((s, c) => s + c.valor, 0);
    const receitaJunto = junto.reduce((s, c) => s + c.valor, 0);
    const receita = receitaVendas + receitaJunto;
    const receitaAnt = FA.vendas.reduce((s, c) => s + c.valor, 0) + FA.junto.reduce((s, c) => s + c.valor, 0);

    const juntoPorProduto = new Map<string, { n: number; v: number; tipo: string }>();
    for (const j of junto) {
      const cur = juntoPorProduto.get(j.pn) || { n: 0, v: 0, tipo: j.tipo };
      cur.n += 1; cur.v += j.valor; juntoPorProduto.set(j.pn, cur);
    }

    // ── gasto: só campanhas do produto
    const meta = new Map(metas.map((m) => [`${m.customer_id}:${m.campaign_id}`, m]));
    const status = new Map(statusContas.map((s) => [String(s.customer_id), String(s.account_status || '')]));
    const doProduto = (cid: unknown, camp: unknown) => comGoogle && (!filtros.conta || String(cid) === filtros.conta) && resolvedor.produtoDe(String(cid), String(camp)) === nome;
    const porDia = new Map<string, { gasto: number }>();
    const porCamp = new Map<string, { gasto: number; cliques: number; impressoes: number; convGoogle: number }>();
    for (const g of gastoDia) {
      if (!doProduto(g.customer_id, g.campaign_id)) continue;
      const custo = Number(g.cost) || 0;
      porDia.set(String(g.date), { gasto: (porDia.get(String(g.date))?.gasto || 0) + custo });
      const k = `${g.customer_id}:${g.campaign_id}`;
      const cur = porCamp.get(k) || { gasto: 0, cliques: 0, impressoes: 0, convGoogle: 0 };
      cur.gasto += custo; cur.cliques += Number(g.clicks) || 0; cur.impressoes += Number(g.impressions) || 0; cur.convGoogle += Number(g.conversions) || 0;
      porCamp.set(k, cur);
    }
    // TikTok: mesmo formato (chave conta:campanha), gasto já em reais
    const tkPorChave = new Map(tk.campanhas.map((c) => [`${c.accountId}:${c.id}`, c]));
    for (const [k, c] of tkPorChave) {
      for (const [d, v] of Object.entries(c.porDiaBrl)) porDia.set(d, { gasto: (porDia.get(d)?.gasto || 0) + v });
      porCamp.set(k, { gasto: c.spendBrl, cliques: c.cliques, impressoes: c.impressoes, convGoogle: 0 });
    }
    const gasto = [...porDia.values()].reduce((s, d) => s + d.gasto, 0);
    const gastoAnterior = gastoAnt.reduce((s, g) => s + (doProduto(g.customer_id, g.campaign_id) ? Number(g.cost) || 0 : 0), 0)
      + tkAnt.campanhas.reduce((s, c) => s + c.spendBrl, 0);

    // vendas reais por campanha (utm_campaign = id da campanha)
    const vendaCamp = new Map<string, { n: number; v: number }>();
    for (const v of vendas) {
      if (!v.utm_campaign) continue;
      const cur = vendaCamp.get(v.utm_campaign) || { n: 0, v: 0 };
      cur.n += 1; cur.v += v.valor; vendaCamp.set(v.utm_campaign, cur);
    }
    for (const j of junto) {
      const pai = vendas.find((v) => v.id === j.pai);
      if (pai?.utm_campaign && vendaCamp.has(pai.utm_campaign)) vendaCamp.get(pai.utm_campaign)!.v += j.valor;
    }

    const ligadas = comGoogle ? [...resolvedor.settings.entries()].filter(([, s]) => s.product_name === nome).map(([k]) => k) : [];
    // Campanha do produto que ainda não gastou no período (acabou de subir numa conta etiquetada) também entra:
    // antes só entrava quem tinha gasto ou ligação própria, e a conta nova ficava de fora do dash.
    const semGasto = metas.filter((m) => doProduto(m.customer_id, m.campaign_id)).map((m) => `${m.customer_id}:${m.campaign_id}`);
    const tkAtivas = [...tkPorChave.entries()].filter(([, c]) => c.status === 'ACTIVE').map(([k]) => k);
    const chaves = new Set([...porCamp.keys(), ...ligadas, ...semGasto, ...tkAtivas]);
    const campanhas = [...chaves].map((k) => {
      const [cid, camp] = k.split(':');
      const t = tkPorChave.get(k);
      const m = t
        ? { account_label: t.accountName, name: t.name, status: t.status === 'ACTIVE' ? 'ENABLED' : t.status === 'PAUSED' ? 'PAUSED' : t.rawStatus, bidding: null, budget: t.budget == null ? null : t.budget * t.fator }
        : meta.get(k);
      const g = porCamp.get(k) || { gasto: 0, cliques: 0, impressoes: 0, convGoogle: 0 };
      const v = vendaCamp.get(camp) || { n: 0, v: 0 };
      const st = status.get(cid) || '';
      return {
        id: k, plataforma: t ? 'tiktok' : 'google', conta: String(m?.account_label || cid), nome: String(m?.name || camp), status: String(m?.status || ''),
        contaSuspensa: ['SUSPENDED', 'CANCELED', 'CLOSED'].includes(st),
        lance: m?.bidding ? String(m.bidding) : null, orcamento: m?.budget == null ? null : Number(m.budget),
        origem: resolvedor.settings.get(k)?.product_source || 'conta',
        gasto: g.gasto, vendas: v.n, receita: v.v, convGoogle: Math.round(g.convGoogle * 10) / 10,
        cpa: v.n > 0 ? g.gasto / v.n : null, roas: g.gasto > 0 ? v.v / g.gasto : null, lucro: v.v - g.gasto,
      };
    }).filter((c) => c.gasto > 0 || c.vendas > 0 || c.status === 'ENABLED').sort((a, b) => b.gasto - a.gasto);

    // ── contas do produto: TODAS as ligadas — etiqueta na conta (a mesma que o Geral grava) OU campanha do produto.
    // Suspensa, desconectada, desativada e sem campanha continuam na lista, só marcadas. Antes a conta só
    // aparecia se tivesse campanha com gasto no período.
    const alvoTag = nome.trim().toLowerCase();
    const porConta = new Map<string, { campanhas: number; ativas: number; gasto: number }>();
    for (const k of chaves) {
      const cid = k.split(':')[0];
      const cur = porConta.get(cid) || { campanhas: 0, ativas: 0, gasto: 0 };
      cur.campanhas += 1; cur.gasto += porCamp.get(k)?.gasto || 0;
      if (String(meta.get(k)?.status || '') === 'ENABLED') cur.ativas += 1;
      porConta.set(cid, cur);
    }
    const linhaConta = new Map(contasRows.map((r) => [String(r.customer_id), r]));
    const etiquetadas = new Set(contasRows.filter((r) => lerTags(r.products).some((t) => t.trim().toLowerCase() === alvoTag)).map((r) => String(r.customer_id)));
    const contasLista = [...new Set([...etiquetadas, ...porConta.keys()])].map((cid) => {
      const r = linhaConta.get(cid);
      const x = porConta.get(cid) || { campanhas: 0, ativas: 0, gasto: 0 };
      const daConta = metas.filter((m) => String(m.customer_id) === cid);
      // a ligação da campanha vale mais que a etiqueta da conta: mostra para onde foram as campanhas dela
      const outrosProdutos = [...new Set(daConta.map((m) => resolvedor.produtoDe(cid, String(m.campaign_id))).filter((p): p is string => !!p && p !== nome))];
      return {
        customerId: cid, nome: String(r?.label || daConta[0]?.account_label || cid),
        suspensa: ['SUSPENDED', 'CANCELED', 'CLOSED'].includes(status.get(cid) || ''),
        conectada: Number(r?.conectada) === 1, ativa: Number(r?.enabled) === 1, etiqueta: etiquetadas.has(cid),
        campanhas: x.campanhas, campanhasAtivas: x.ativas, gasto: x.gasto, outrosProdutos,
      };
    }).filter((c) => comGoogle && !tk.contas.some((a) => a.id === c.customerId))
      .map((c) => ({ ...c, plataforma: 'google' as 'google' | 'tiktok' }))
      .concat(tk.contas.map((a) => {
        const daConta = tk.campanhas.filter((c) => c.accountId === a.id);
        return {
          customerId: a.id, nome: a.name, suspensa: false, conectada: true, ativa: a.enabled, etiqueta: true,
          campanhas: daConta.length, campanhasAtivas: daConta.filter((c) => c.status === 'ACTIVE').length,
          gasto: daConta.reduce((s, c) => s + c.spendBrl, 0), outrosProdutos: a.products.filter((p) => p !== nome), plataforma: 'tiktok' as const,
        };
      }))
      .sort((a, b) => Number(a.suspensa) - Number(b.suspensa) || b.gasto - a.gasto || a.nome.localeCompare(b.nome));

    // Cobertura: vendas que vieram de campanha cujo gasto conhecemos.
    const idsCamp = new Set(campanhas.map((c) => c.id.split(':')[1]));
    const coberta = (v: Compra) => !!v.utm_campaign && idsCamp.has(v.utm_campaign);
    const vendasCobertas = vendas.filter(coberta);
    const idsCobertas = new Set(vendasCobertas.map((v) => v.id));
    const receitaCoberta = vendasCobertas.reduce((s, v) => s + v.valor, 0) + junto.filter((j) => idsCobertas.has(j.pai)).reduce((s, j) => s + j.valor, 0);
    const vendasSemCampanha = vendas.length - vendasCobertas.length;
    const cobertasAnt = FA.vendas.filter(coberta);
    const idsCobAnt = new Set(cobertasAnt.map((v) => v.id));
    const receitaCobAnt = cobertasAnt.reduce((s, v) => s + v.valor, 0) + FA.junto.filter((j) => idsCobAnt.has(j.pai)).reduce((s, j) => s + j.valor, 0);
    // De que conta são as vendas de fora? O padrão de UTM põe o nome da conta no utm_source.
    const fora = new Map<string, number>();
    for (const v of vendas) {
      if (coberta(v)) continue;
      const o = v.utm_source || '';
      const conta = !v.utm_campaign ? '(sem campanha na UTM)' : (o.match(/^[A-Za-z]{1,4}-?\d{1,4}/)?.[0] || o || '(sem origem)').toUpperCase();
      fora.set(conta, (fora.get(conta) || 0) + 1);
    }

    // ── reembolso, recusa, pix
    const ev = new Map(outrosEventos.map((e) => [String(e.ev), { n: Number(e.n) || 0, v: Number(e.v) || 0 }]));
    // "Vendas Pendentes" (igual UTMify): Pix gerado / em análise que ainda não virou compra. Índices de event_name e (transaction_id, event_name).
    const pendentesRows = await d1Query(
      `SELECT COALESCE(SUM(__BRL__), 0) AS v FROM purchases p WHERE product_name = ? AND event_name IN ('pix_generated', 'in_process') AND created_at BETWEEN ? AND ?
         AND NOT EXISTS (SELECT 1 FROM purchases q WHERE q.event_name = 'purchase' AND q.transaction_id = p.transaction_id)${ff.sql}`,
      [nome, per.desdeUtc, per.ateUtc, ...ff.params]
    ).catch(() => [] as any[]);
    // "Vendas Inic." do funil da UTMify: pedidos do produto principal criados no período, cada transação uma vez.
    const iniciadasRows = await d1Query(
      `SELECT COUNT(DISTINCT COALESCE(transaction_id, CAST(id AS TEXT))) AS n FROM purchases WHERE product_name = ? AND created_at BETWEEN ? AND ?
         AND event_name IN ('purchase', 'pix_generated', 'in_process', 'payment_refused', 'canceled') AND COALESCE(purchase_type, 'front') = 'front'${ff.sql}`,
      [nome, per.desdeUtc, per.ateUtc, ...ff.params]
    ).catch(() => [] as any[]);
    const reembolsoN = (ev.get('refund')?.n || 0) + (ev.get('chargeback')?.n || 0) + (ev.get('chargedback')?.n || 0);
    const reembolsoV = (ev.get('refund')?.v || 0) + (ev.get('chargeback')?.v || 0) + (ev.get('chargedback')?.v || 0);

    // ── taxa da plataforma e lucro
    const bruto = Number(taxaRows[0]?.bruto) || 0;
    const taxaPct = bruto > 0 ? (1 - (Number(taxaRows[0]?.liquido) || 0) / bruto) * 100 : null;
    const taxa = taxaPct == null ? 0 : (receita * taxaPct) / 100;
    // Custos PRÓPRIOS deste produto (aba Taxas e Despesas do painel dele)
    const cfgRow = await d1Query('SELECT value FROM kv_config WHERE key = ?', [chaveConfig(produto.name)]);
    let cfgSalva: unknown = null;
    try { cfgSalva = cfgRow[0]?.value ? JSON.parse(String(cfgRow[0].value)) : null; } catch { cfgSalva = null; }
    const cfg = normalizarConfig(cfgSalva);
    const despesasTotal = (await lerDespesas(produto.name)).filter((d) => d.data >= per.startDate && d.data <= per.endDate).reduce((s, d) => s + d.valor, 0);
    const imposto = (receita * cfg.taxas.imposto_pct) / 100;
    const taxaExtra = (receita * cfg.taxas.taxa_extra_pct) / 100;
    const custoProduto = vendas.length * cfg.taxas.custo_por_venda;
    const lucro = receita - taxa - imposto - taxaExtra - custoProduto - despesasTotal - reembolsoV - gasto;

    // ── páginas do produto
    const paginas = funilPag
      .filter((f) => produtoDoHost(String(f.hostname), produtosTodos)?.name === nome)
      .map((f) => ({ hostname: String(f.hostname), visitantes: Number(f.v) || 0, checkouts: Number(f.c) || 0 }))
      .sort((a, b) => b.visitantes - a.visitantes);
    const visitantes = paginas.reduce((s, p) => s + p.visitantes, 0);
    const checkouts = paginas.reduce((s, p) => s + p.checkouts, 0);

    // ── série diária
    const serie = new Map<string, { date: string; gasto: number; receita: number }>();
    for (let i = 0; i < per.days; i++) {
      const d = format(subDays(parseISO(per.endDate), per.days - 1 - i), 'yyyy-MM-dd');
      serie.set(d, { date: d, gasto: porDia.get(d)?.gasto || 0, receita: 0 });
    }
    for (const c of [...vendas, ...junto]) {
      const d = serie.get(diaBrt(c.created_at));
      if (d) d.receita += c.valor;
    }

    const n = vendas.length;
    const nCob = vendasCobertas.length;
    const cpa = nCob > 0 ? gasto / nCob : null;
    const taxaCob = taxaPct == null ? 0 : (receitaCoberta * taxaPct) / 100;
    const payload = {
      produto: {
        name: produto.name, label: produto.label, kind: produto.kind, cpaTarget: produto.cpaTarget,
        dominios: hosts.length, checkoutsCadastrados: produto.tokens.filter((t) => t.type === 'checkout').length,
      },
      periodo: { startDate: per.startDate, endDate: per.endDate, days: per.days, anterior: { startDate: antIni, endDate: antFim } },
      plataforma: plat,
      tiktok: { contas: tk.contas.length, erros: tk.erros, sincronizadoEm: sincronizadoEm(tk.contas) },
      moedas: moedasRows.map((m) => ({ moeda: String(m.moeda), n: Number(m.n) || 0, bruto: Number(m.bruto) || 0 })),
      resumo: {
        vendas: n, vendasAnt: FA.vendas.length, receita, receitaAnt, receitaVendas, receitaJunto,
        ticket: n > 0 ? receita / n : 0,
        gasto, gastoAnt: gastoAnterior, cpa, cpaAnt: cobertasAnt.length > 0 ? gastoAnterior / cobertasAnt.length : null,
        roas: gasto > 0 ? receitaCoberta / gasto : null, roasAnt: gastoAnterior > 0 ? receitaCobAnt / gastoAnterior : null,
        vendasCobertas: nCob, receitaCoberta, cobertura: n > 0 ? (nCob / n) * 100 : 0,
        lucroAnuncio: receitaCoberta - taxaCob - gasto,
        imposto, taxaExtra, custoProduto, despesasTotal, impostoPct: cfg.taxas.imposto_pct, taxaExtraPct: cfg.taxas.taxa_extra_pct,
        taxaPct, taxa, reembolsoN, reembolsoV, reembolsoPct: n > 0 ? (reembolsoN / n) * 100 : 0,
        lucro, margem: receita > 0 ? (lucro / receita) * 100 : 0, pendentes: Number(pendentesRows[0]?.v) || 0,
      },
      junto: [...juntoPorProduto.entries()].map(([pn, x]) => ({ produto: pn, tipo: x.tipo, n: x.n, receita: x.v, taxa: n > 0 ? (x.n / n) * 100 : 0 })).sort((a, b) => b.receita - a.receita),
      pagamento: {
        pixGerado: ev.get('pix_generated')?.n || 0, recusado: ev.get('payment_refused')?.n || 0,
        abandono: ev.get('abandoned_checkout')?.n || 0, cancelado: ev.get('canceled')?.n || 0,
      },
      funil: { cliques: [...porCamp.values()].reduce((a, c) => a + (c.cliques || 0), 0), iniciadas: Number(iniciadasRows[0]?.n) || 0, visitantes, checkouts, vendas: n, paginas: paginas.slice(0, 12) },
      campanhas,
      contas: contasLista.length,
      contasLista,
      avisos: {
        semCampanha: campanhas.length === 0,
        vendasSemCampanha,
        vendasFora: [...fora.entries()].map(([conta, vendasN]) => ({ conta, vendas: vendasN })).sort((a, b) => b.vendas - a.vendas).slice(0, 8),
        semDominio: hosts.length === 0,
        semTaxaMedida: taxaPct == null,
      },
      diario: [...serie.values()].map((d) => ({ ...d, lucro: d.receita - d.gasto })),
    };
    cacheSet(key, payload);
    return NextResponse.json(payload);
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
