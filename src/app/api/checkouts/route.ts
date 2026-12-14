import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/supabase';
import { d1Query } from '@/lib/d1';
import { lerPeriodo } from '@/lib/periodo';
import { lerProduto, listarProdutos, produtoDoHost } from '@/lib/produtos';

// CHECKOUTS — qual plataforma de pagamento converte melhor.
//
// A medida que importa é a APROVAÇÃO: de cada 100 pessoas que tentaram pagar,
// quantas conseguiram. É o número que mais varia entre plataformas e o que
// menos aparece em relatório — a plataforma mostra o que vendeu, não o que
// recusou.
//
//   aprovação = vendas ÷ (vendas + cartão recusado)
//   pix pago  = vendas no pix ÷ pix gerados
//   abandono  = abandonos ÷ (abandonos + tentativas de pagamento)
//   reembolso = (reembolso + chargeback) ÷ vendas
//
// AVISO QUE A TELA SEMPRE MOSTRA: comparar plataformas que vendem produtos
// diferentes, em países diferentes, não mede o checkout — mede o público. A
// comparação só é justa produto a produto, e é por isso que a tela separa.

type Linha = {
  vendas: number; recusado: number; pixGerado: number; pixPago: number; abandono: number;
  reembolso: number; chargeback: number; cancelado: number; receita: number; cartao: number;
};
const zero = (): Linha => ({ vendas: 0, recusado: 0, pixGerado: 0, pixPago: 0, abandono: 0, reembolso: 0, chargeback: 0, cancelado: 0, receita: 0, cartao: 0 });

function metricas(l: Linha) {
  const tentativas = l.vendas + l.recusado;
  return {
    ...l,
    tentativas,
    aprovacao: tentativas > 0 ? (l.vendas / tentativas) * 100 : null,
    pixPagoPct: l.pixGerado > 0 ? (l.pixPago / l.pixGerado) * 100 : null,
    abandonoPct: l.abandono + tentativas > 0 ? (l.abandono / (l.abandono + tentativas)) * 100 : null,
    reembolsoPct: l.vendas > 0 ? ((l.reembolso + l.chargeback) / l.vendas) * 100 : null,
    ticket: l.vendas > 0 ? l.receita / l.vendas : 0,
  };
}

/** Quanto se ganharia levando a aprovação deste checkout até a referência. */
function perdaPorRecusa(l: ReturnType<typeof metricas>, referencia: number) {
  if (!l.aprovacao || l.aprovacao >= referencia || l.tentativas < 30) return null;
  const vendasNaReferencia = l.tentativas * (referencia / 100);
  const aMais = vendasNaReferencia - l.vendas;
  return aMais >= 1 ? { vendas: aMais, valor: aMais * l.ticket } : null;
}

export async function GET(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const sp = new URL(request.url).searchParams;
  const per = lerPeriodo(sp, 30);
  const filtro = lerProduto(sp);

  try {
    const [eventos, funilPag, produtos, porPais, porForma] = await Promise.all([
      d1Query(
        `SELECT LOWER(platform) AS plat, product_name AS pn, event_name AS ev,
                COALESCE(UPPER(payment_method), '') AS forma, COUNT(*) AS n, COALESCE(SUM(__BRL__), 0) AS v
         FROM purchases WHERE created_at BETWEEN ? AND ?
         GROUP BY LOWER(platform), product_name, event_name, COALESCE(UPPER(payment_method), '')`,
        [per.desdeUtc, per.ateUtc]
      ),
      // cliques no botão de comprar, por página (o monitor já soma isso por dia)
      d1Query('SELECT hostname, SUM(checkouts) AS c FROM upfiy_page_funnel WHERE date BETWEEN ? AND ? GROUP BY hostname', [per.startDate, per.endDate]),
      listarProdutos(true),
      // Aprovação por país: cartão estrangeiro recusa muito mais, e isso decide
      // onde vale anunciar. Só vale porque a recusa TAMBÉM traz o país.
      d1Query(
        `SELECT LOWER(platform) AS plat, COALESCE(NULLIF(geo_country,''), NULLIF(customer_country,''), '') AS pais,
                event_name AS ev, COUNT(*) AS n, COALESCE(SUM(__BRL__), 0) AS v
         FROM purchases WHERE created_at BETWEEN ? AND ? AND event_name IN ('purchase','payment_refused')
         GROUP BY LOWER(platform), pais, event_name`,
        [per.desdeUtc, per.ateUtc]
      ),
      // Aprovação por forma de pagamento: débito e carteira digital costumam ter
      // aprovação muito pior que crédito, e dá para desligar no checkout.
      d1Query(
        `SELECT LOWER(platform) AS plat, LOWER(COALESCE(payment_method,'')) AS forma,
                event_name AS ev, COUNT(*) AS n, COALESCE(SUM(__BRL__), 0) AS v
         FROM purchases WHERE created_at BETWEEN ? AND ? AND event_name IN ('purchase','payment_refused')
         GROUP BY LOWER(platform), forma, event_name`,
        [per.desdeUtc, per.ateUtc]
      ),
    ]);

    const porPlataforma = new Map<string, Linha>();
    const porProduto = new Map<string, Linha>(); // chave "plataforma|produto"
    const nomes = new Set(produtos.map((p) => p.name));

    for (const r of eventos) {
      const plat = String(r.plat || 'sem plataforma');
      const pn = r.pn ? String(r.pn) : '(produto não cadastrado)';
      if (filtro && pn !== filtro) continue;
      const n = Number(r.n) || 0;
      const v = Number(r.v) || 0;
      const ev = String(r.ev);
      const forma = String(r.forma);
      const aplica = (l: Linha) => {
        if (ev === 'purchase') {
          l.vendas += n; l.receita += v;
          if (forma.includes('PIX')) l.pixPago += n;
          else if (forma && forma !== 'NONE' && forma !== 'FREE') l.cartao += n;
        } else if (ev === 'payment_refused') l.recusado += n;
        else if (ev === 'pix_generated') l.pixGerado += n;
        else if (ev === 'abandoned_checkout') l.abandono += n;
        else if (ev === 'refund') l.reembolso += n;
        else if (ev === 'chargeback' || ev === 'chargedback') l.chargeback += n;
        else if (ev === 'canceled') l.cancelado += n;
      };
      if (!porPlataforma.has(plat)) porPlataforma.set(plat, zero());
      aplica(porPlataforma.get(plat)!);
      const k = `${plat}|${pn}`;
      if (!porProduto.has(k)) porProduto.set(k, zero());
      aplica(porProduto.get(k)!);
    }

    // cliques no botão de comprar, agrupados por produto (pelo domínio da página)
    const cliquesProduto = new Map<string, number>();
    for (const f of funilPag) {
      const dono = produtoDoHost(String(f.hostname), produtos);
      if (!dono) continue;
      cliquesProduto.set(dono.name, (cliquesProduto.get(dono.name) || 0) + (Number(f.c) || 0));
    }

    const plataformas = [...porPlataforma.entries()]
      .map(([plat, l]) => ({ plataforma: plat, ...metricas(l) }))
      .filter((p) => p.tentativas + p.abandono > 0)
      .sort((a, b) => b.vendas - a.vendas);

    // Referência = a melhor aprovação entre as plataformas com volume real.
    const comVolume = plataformas.filter((p) => p.tentativas >= 50 && p.aprovacao != null);
    const melhor = comVolume.length ? Math.max(...comVolume.map((p) => p.aprovacao!)) : null;

    const combinacoes = [...porProduto.entries()]
      .map(([k, l]) => {
        const [plataforma, produto] = k.split('|');
        const m = metricas(l);
        const cliques = cliquesProduto.get(produto) || 0;
        // Se os cliques medidos sao menos que as tentativas de pagamento, faltam
        // dominios no rastreamento: a taxa sairia inflada. Melhor nao mostrar.
        const cobre = cliques >= m.tentativas;
        return {
          plataforma, produto, ...m,
          cliqueComprar: cliques,
          cliqueAteVenda: cobre && cliques > 0 ? (m.vendas / cliques) * 100 : null,
          cliqueIncompleto: cliques > 0 && !cobre,
          cadastrado: nomes.has(produto),
          perda: melhor != null ? perdaPorRecusa(m, melhor) : null,
        };
      })
      .filter((c) => c.tentativas >= 10)
      .sort((a, b) => b.tentativas - a.tentativas);

    // Só dá para dizer "esta plataforma é melhor" quando o MESMO produto rodou nas duas.
    const porNome = new Map<string, Set<string>>();
    for (const c of combinacoes) {
      if (!porNome.has(c.produto)) porNome.set(c.produto, new Set());
      porNome.get(c.produto)!.add(c.plataforma);
    }
    const comparaveis = [...porNome.entries()].filter(([, s]) => s.size > 1).map(([produto, s]) => ({ produto, plataformas: [...s] }));

    // ── aprovação por país e por forma de pagamento
    const recortar = (linhas: any[], campo: string, minimo: number) => {
      const m = new Map<string, { plataforma: string; chave: string; vendas: number; recusado: number; receita: number }>();
      for (const r of linhas) {
        const chave = String(r[campo] || '').trim();
        if (!chave) continue;
        const k = `${r.plat}|${chave}`;
        const cur = m.get(k) || { plataforma: String(r.plat), chave, vendas: 0, recusado: 0, receita: 0 };
        if (String(r.ev) === 'purchase') { cur.vendas += Number(r.n) || 0; cur.receita += Number(r.v) || 0; }
        else cur.recusado += Number(r.n) || 0;
        m.set(k, cur);
      }
      return [...m.values()]
        .map((l) => ({ ...l, tentativas: l.vendas + l.recusado, aprovacao: l.vendas + l.recusado > 0 ? (l.vendas / (l.vendas + l.recusado)) * 100 : null,
                       ticket: l.vendas > 0 ? l.receita / l.vendas : 0 }))
        .filter((l) => l.tentativas >= minimo)
        .sort((a, b) => b.tentativas - a.tentativas);
    };
    const paises = recortar(porPais, 'pais', 10);
    const formas = recortar(porForma, 'forma', 10);

    // Onde está o dinheiro parado, em ordem de tamanho.
    const oportunidades: { tipo: string; onde: string; texto: string; valor: number; teto?: number }[] = [];
    for (const c of combinacoes) {
      if (c.perda) {
        oportunidades.push({
          tipo: 'recusa', onde: `${c.plataforma} · ${c.produto}`, valor: c.perda.valor,
          texto: `Aprovação de ${c.aprovacao!.toFixed(0)}% contra ${melhor!.toFixed(0)}% do melhor checkout. Nas mesmas ${c.tentativas} tentativas isso seriam ~${Math.round(c.perda.vendas)} vendas a mais.`,
        });
      }
    }
    for (const p of plataformas) {
      if (p.pixGerado >= 50 && p.pixPagoPct != null && p.pixPagoPct < 70) {
        const naoPagos = p.pixGerado - p.pixPago;
        const teto = naoPagos * p.ticket;
        // Recuperacao de pix vencido fica na casa de 10 a 20% com lembrete. Usar o
        // teto para priorizar poria essa linha sempre em primeiro, o que e falso.
        oportunidades.push({
          tipo: 'pix', onde: p.plataforma, valor: teto * 0.15, teto,
          texto: `${naoPagos} pix gerados e não pagos (${p.pixPagoPct.toFixed(0)}% pagam). Se todos pagassem seriam ${Math.round(teto).toLocaleString('pt-BR')} reais — na prática um lembrete recupera algo entre 10% e 20%.`,
        });
      }
    }
    // Forma de pagamento que quase nunca aprova: dá para desligar no checkout.
    for (const f of formas) {
      // recusado === 0 significa forma que nao e recusada (pix, boleto): nao entra aqui
      if (f.aprovacao != null && f.aprovacao < 25 && f.tentativas >= 15 && f.recusado > 0) {
        const ticketPlat = plataformas.find((p) => p.plataforma === f.plataforma)?.ticket || 0;
        oportunidades.push({
          tipo: 'forma', onde: `${f.plataforma} · ${f.chave}`, valor: f.recusado * ticketPlat * 0.3,
          texto: `${f.tentativas} tentativas com ${f.chave} e só ${f.vendas} aprovada(s). Se o checkout oferece essa forma e ela nunca passa, vale desligar — a pessoa tentaria outra em vez de desistir. (O valor ao lado é estimativa: supõe que 30% dessas tentativas virariam venda por outra forma.)`,
        });
      }
    }
    oportunidades.sort((a, b) => b.valor - a.valor);

    return NextResponse.json({
      periodo: { startDate: per.startDate, endDate: per.endDate, days: per.days },
      produto: filtro,
      plataformas,
      combinacoes,
      comparaveis,
      paises,
      formas,
      melhorAprovacao: melhor,
      oportunidades: oportunidades.slice(0, 8),
      // A tela usa isto para ser honesta sobre o que a comparação vale.
      justo: comparaveis.length > 0,
    });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
