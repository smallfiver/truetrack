import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/supabase';
import { d1Query } from '@/lib/d1';
import { lerPeriodo } from '@/lib/periodo';
import {
  listLiveAccounts, gaqlForAccount, listConversionActions, setConversionActionPrimary, findConnectedAccount, ehNossaAcao,
} from '@/lib/google-ads-d1';
import { acharProduto, lerProduto, filtroProdutoSQL } from '@/lib/produtos';

// Comparativo de conversões, conta por conta:
//   o que a PLATAFORMA vendeu  x  o que cada AÇÃO do Google contou  x  o que a NOSSA entregou.
//
// É a tela que responde "já posso deixar a nossa ação guiando o lance?". Hoje quem
// guia é a tag do site ou a UTMify — que perdem venda. A nossa recebe tudo, mas
// está como secundária. Virar a chave muda lance de campanha no ar, então a
// decisão é sempre um clique de quem manda, com o número na frente.

// A NOSSA ação: aceita o nome novo (TAG TrueTrack - Compra) e os antigos (TAG UPFIY - Compra, Tracking CRM - Compra).
const cache = new Map<string, { at: number; data: unknown }>();

type Acao = { id: string; nome: string; tipo: string; principal: boolean; nossa: boolean; conversoes: number; todas: number; valor: number };

export async function GET(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const sp = new URL(request.url).searchParams;
  const { startDate, endDate, days, desdeUtc, ateUtc } = lerPeriodo(sp, 7);

  // Por produto: vendas e entregas só dele, e só as contas que venderam esse produto no período.
  // O que o Google contou (barras azuis) continua sendo da conta inteira — o Google não separa por produto.
  const produto = await acharProduto(lerProduto(sp));
  const fProd = filtroProdutoSQL(produto?.name ?? null, 'p.product_name');
  const chave = `${startDate}:${endDate}:${produto?.name ?? ''}`;
  const hit = cache.get(chave);
  if (hit && Date.now() - hit.at < 20 * 60_000 && !sp.get('fresh')) return NextResponse.json(hit.data);

  const [contas, vendas, entregas] = await Promise.all([
    listLiveAccounts(),
    // A verdade: vendas aprovadas na plataforma, atribuídas à conta pela campanha.
    d1Query(
      `SELECT m.customer_id AS cid, COUNT(*) AS n,
              SUM(CASE WHEN COALESCE(p.gclid,'') != '' OR COALESCE(p.gbraid,'') != '' OR COALESCE(p.wbraid,'') != '' THEN 1 ELSE 0 END) AS com_clique,
              SUM(__BRL_P__) AS receita
       FROM purchases p JOIN upfiy_campaign_meta m ON m.campaign_id = p.utm_campaign
       WHERE p.event_name = 'purchase' AND p.created_at BETWEEN ? AND ?${fProd.sql} GROUP BY m.customer_id`,
      [desdeUtc, ateUtc, ...fProd.params]
    ),
    // O que o nosso sistema entregou (ou não) em cada conta.
    d1Query(
      `SELECT m.customer_id AS cid, c.status, COUNT(*) AS n
       FROM conversions_log c
       JOIN purchases p ON p.transaction_id = c.transaction_id AND p.event_name = 'purchase'
       JOIN upfiy_campaign_meta m ON m.campaign_id = p.utm_campaign
       WHERE c.destination = 'google_ads' AND p.created_at BETWEEN ? AND ?${fProd.sql} GROUP BY m.customer_id, c.status`,
      [desdeUtc, ateUtc, ...fProd.params]
    ),
  ]);

  const vendaPor = new Map(vendas.map((v) => [String(v.cid), v]));
  const entregaPor = new Map<string, Record<string, number>>();
  for (const e of entregas) {
    const k = String(e.cid);
    entregaPor.set(k, { ...(entregaPor.get(k) || {}), [String(e.status)]: Number(e.n) || 0 });
  }

  const linhas = await Promise.all(
    contas.filter((acc) => !produto || vendaPor.has(acc.customerId)).map(async (acc) => {
      const cid = acc.customerId;
      const base = {
        conta: acc.label, customerId: cid,
        plataforma: Number(vendaPor.get(cid)?.n) || 0,
        plataformaComClique: Number(vendaPor.get(cid)?.com_clique) || 0,
        receita: Number(vendaPor.get(cid)?.receita) || 0,
        entregues: entregaPor.get(cid)?.sent || 0,
        recusadas: entregaPor.get(cid)?.error || 0,
        esperando: entregaPor.get(cid)?.skipped || 0,
      };
      try {
        const [acoes, metricas] = await Promise.all([
          listConversionActions(acc),
          gaqlForAccount(
            acc,
            `SELECT segments.conversion_action, metrics.conversions, metrics.all_conversions, metrics.all_conversions_value
             FROM customer WHERE segments.date BETWEEN '${startDate}' AND '${endDate}'`
          ),
        ]);
        const porAcao = new Map<string, { c: number; t: number; v: number }>();
        for (const m of metricas) {
          const id = String(m.segments?.conversionAction || '').split('/').pop() || '';
          const cur = porAcao.get(id) || { c: 0, t: 0, v: 0 };
          cur.c += Number(m.metrics?.conversions) || 0;
          cur.t += Number(m.metrics?.allConversions) || 0;
          cur.v += Number(m.metrics?.allConversionsValue) || 0;
          porAcao.set(id, cur);
        }
        const compras: Acao[] = acoes
          .filter((a) => a.status === 'ENABLED' && a.category === 'PURCHASE')
          .map((a) => ({
            id: a.id, nome: a.name, tipo: a.type, principal: a.primary, nossa: ehNossaAcao(a.name),
            conversoes: Math.round((porAcao.get(a.id)?.c || 0) * 10) / 10,
            todas: Math.round((porAcao.get(a.id)?.t || 0) * 10) / 10,
            valor: porAcao.get(a.id)?.v || 0,
          }));

        const nossa = compras.find((a) => a.nossa) || null;
        const guia = compras.filter((a) => a.principal && !a.nossa);
        const contadoPeloGuia = guia.reduce((s, a) => s + a.todas, 0);
        const principais = compras.filter((a) => a.principal).length;

        // Veredito — em ordem de gravidade.
        let veredito: string; let nivel: 'ok' | 'pronta' | 'atencao' | 'espera' | 'problema';
        if (principais > 1) { nivel = 'problema'; veredito = `${principais} ações de compra como principal: a venda está sendo contada em dobro.`; }
        else if (!nossa) { nivel = 'espera'; veredito = 'Ainda sem a nossa ação de conversão nesta conta.'; }
        else if (nossa.principal && principais === 1) { nivel = 'ok'; veredito = 'A nossa ação já é a única principal: o lance usa 100% das vendas.'; }
        else if (base.plataforma < 5) { nivel = 'espera'; veredito = 'Poucas vendas no período para comparar — espere juntar pelo menos 5.'; }
        else if (nossa.todas >= base.plataforma * 0.8 && nossa.todas >= contadoPeloGuia) {
          nivel = 'pronta';
          veredito = `Pronta para virar: a nossa contou ${nossa.todas} de ${base.plataforma} vendas e a atual só ${contadoPeloGuia}.`;
        } else if (nossa.todas < base.plataforma * 0.5) {
          nivel = 'atencao';
          veredito = `A nossa só contou ${nossa.todas} de ${base.plataforma} vendas — ainda não é confiável para guiar o lance.`;
        } else { nivel = 'espera'; veredito = `A nossa contou ${nossa.todas} de ${base.plataforma}; a atual, ${contadoPeloGuia}. Deixe rodar mais uns dias.`; }

        return { ...base, acoes: compras, contadoPeloGuia, veredito, nivel, erro: null as string | null };
      } catch (err) {
        return { ...base, acoes: [] as Acao[], contadoPeloGuia: 0, veredito: 'Não consegui ler esta conta no Google.', nivel: 'espera' as const,
                 erro: err instanceof Error ? err.message : String(err) };
      }
    })
  );

  const ordem = { problema: 0, pronta: 1, atencao: 2, espera: 3, ok: 4 } as Record<string, number>;
  linhas.sort((a, b) => ordem[a.nivel] - ordem[b.nivel] || b.plataforma - a.plataforma);

  const data = {
    periodo: { startDate, endDate, days },
    contas: linhas,
    resumo: {
      plataforma: linhas.reduce((s, l) => s + l.plataforma, 0),
      contadoHoje: Math.round(linhas.reduce((s, l) => s + l.contadoPeloGuia, 0)),
      entregues: linhas.reduce((s, l) => s + l.entregues, 0),
      prontas: linhas.filter((l) => l.nivel === 'pronta').length,
      emDobro: linhas.filter((l) => l.nivel === 'problema').length,
    },
  };
  cache.set(chave, { at: Date.now(), data });
  return NextResponse.json(data);
}

/** Vira a chave: a nossa ação passa a ser a ÚNICA principal de compra da conta. */
export async function POST(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const b = await request.json().catch(() => ({}));
  // Tira UMA ação do papel de principal (vira secundária: continua registrando, só para de guiar o lance). Serve para desfazer venda contada em dobro.
  // Trava: nunca deixa a conta sem nenhuma ação principal de compra.
  if (b.action === 'rebaixar') {
    const conta = await findConnectedAccount(String(b.customer_id || ''));
    if (!conta) return NextResponse.json({ error: 'Conta não conectada' }, { status: 404 });
    const compras = (await listConversionActions(conta)).filter((a) => a.status === 'ENABLED' && a.category === 'PURCHASE');
    const alvo = compras.find((a) => String(a.id) === String(b.action_id || ''));
    if (!alvo || !alvo.primary) return NextResponse.json({ error: 'Essa ação não é uma das principais de compra desta conta.' }, { status: 400 });
    if (compras.filter((a) => a.primary).length < 2) return NextResponse.json({ error: 'A conta ficaria sem nenhuma ação principal de compra: não vou tirar a única.' }, { status: 400 });
    await setConversionActionPrimary(conta, alvo.id, false);
    cache.clear();
    await d1Query(
      'INSERT INTO upfiy_notifications (user_id, type, title, message, data) VALUES (?, ?, ?, ?, ?)',
      [user.id, 'conversion_switch', `${conta.label} · "${alvo.name}" virou secundária`, 'Continua registrando vendas; parou de guiar o lance.', JSON.stringify({ customer_id: conta.customerId, action_id: alvo.id })]
    ).catch(() => {});
    return NextResponse.json({ ok: true, secundaria: alvo.name });
  }
  if (b.action !== 'virar') return NextResponse.json({ error: 'Ação desconhecida' }, { status: 400 });

  const acc = await findConnectedAccount(String(b.customer_id || ''));
  if (!acc) return NextResponse.json({ error: 'Conta não conectada' }, { status: 404 });

  const compras = (await listConversionActions(acc)).filter((a) => a.status === 'ENABLED' && a.category === 'PURCHASE');
  const nossa = compras.find((a) => ehNossaAcao(a.name) && a.uploadable);
  if (!nossa) return NextResponse.json({ error: 'Esta conta ainda não tem a nossa ação de conversão' }, { status: 400 });

  // Primeiro promove a nossa; só depois rebaixa as outras — assim a conta nunca
  // fica um instante sequer sem nenhuma ação principal.
  await setConversionActionPrimary(acc, nossa.id, true);
  const rebaixadas: string[] = [];
  for (const a of compras) {
    if (a.id !== nossa.id && a.primary) { await setConversionActionPrimary(acc, a.id, false); rebaixadas.push(a.name); }
  }
  cache.clear();
  await d1Query(
    'INSERT INTO upfiy_notifications (user_id, type, title, message, data) VALUES (?, ?, ?, ?, ?)',
    [user.id, 'conversion_switch', `${acc.label} · lance agora usa a nossa conversão`,
     rebaixadas.length ? `Viraram secundárias: ${rebaixadas.join(', ')}` : 'Não havia outra principal.',
     JSON.stringify({ customer_id: acc.customerId, rebaixadas })]
  ).catch(() => {});
  return NextResponse.json({ ok: true, promovida: nossa.name, rebaixadas });
}
