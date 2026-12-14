import { d1Query } from '@/lib/d1';
import { criarResolvedorDeProduto } from '@/lib/google-ads-d1';
import { carregarVendas, limitesBrt } from '@/lib/vendas-unificadas';
import { taxasDasPlataformas, sqlFracaoTaxaEImposto } from '@/lib/taxas-plataforma';

// LUCRO POR PÁGINA DE DESTINO: qual página (presell/VSL) recebe o dinheiro do anúncio e devolve lucro.
//
// Como se liga cada coisa à página (tudo por campanha, sem inventar dado):
//   página da campanha = o endereço (hostname) que mais recebeu visita vinda dela (eventos do site com o utm_campaign dela).
//   Campanha que manda para mais de uma página divide gasto, vendas e receita pela fatia de visitas de cada página.
//   gasto  = cópia local do Google (upfiy_campaign_daily); receita = vendas únicas (lib/vendas-unificadas) da campanha;
//   taxas  = taxa da plataforma de pagamento + imposto cadastrado (mesma régua do Resumo), na proporção da campanha.
// Limite honesto: o gasto não é medido por página no Google (a campanha é a menor peça), então campanha com várias
// páginas fica dividida por visitas, e campanha sem visita registrada cai em "Sem página identificada".

export type LinhaPagina = {
  pagina: string; campanhas: number; visitas: number; checkouts: number;
  vendas: number; receita: number; gasto: number; taxas: number; lucro: number;
  roas: number | null; conversaoPct: number | null; custoPorVisita: number | null; custoPorVenda: number | null;
  amostraPequena: boolean;
};
export type PaginasResposta = {
  periodo: { desde: string; ate: string }; produto: string | null;
  linhas: LinhaPagina[]; total: LinhaPagina; avisos: string[]; geradoEm: string;
};

const SEM_PAGINA = '(sem página identificada)';
const host = (h: unknown) => String(h || '').toLowerCase().replace(/^www\./, '').trim();

export async function analisarPaginas(opts: { produto?: string | null; desde: string; ate: string }): Promise<PaginasResposta> {
  const { desde, ate } = opts;
  const produto = opts.produto || null;
  const { desdeUtc, ateUtc } = limitesBrt(desde, ate);
  const ms = (utc: string) => Date.parse(utc.replace(' ', 'T') + 'Z');
  const utc = (t: number) => new Date(t).toISOString().slice(0, 19).replace('T', ' ');

  const taxasPlat = await taxasDasPlataformas();
  const { sql: fracao } = await sqlFracaoTaxaEImposto(taxasPlat);
  const [resolvedor, gastoRows, eventos, taxaRows, vendas] = await Promise.all([
    criarResolvedorDeProduto(),
    d1Query('SELECT customer_id, campaign_id, SUM(cost) AS cost FROM upfiy_campaign_daily WHERE date BETWEEN ? AND ? GROUP BY customer_id, campaign_id', [desde, ate]),
    // Faixa de id (o mesmo truque do Resumo): `events` tem milhões de linhas e filtrar só por data lia a tabela toda.
    d1Query(
      `SELECT utm_campaign AS camp, hostname AS host,
              SUM(CASE WHEN event_name IN ('landing', 'page_view') THEN 1 ELSE 0 END) AS visitas,
              SUM(CASE WHEN event_name = 'initiate_checkout' THEN 1 ELSE 0 END) AS checkouts, COUNT(*) AS total
       FROM events
       WHERE id >= (SELECT id FROM events WHERE created_at >= ? ORDER BY created_at LIMIT 1)
         AND id < COALESCE((SELECT id FROM events WHERE created_at >= ? ORDER BY created_at LIMIT 1), 9223372036854775807)
         AND created_at BETWEEN ? AND ? AND utm_campaign IS NOT NULL AND utm_campaign != '' AND hostname IS NOT NULL AND hostname != ''
       GROUP BY utm_campaign, hostname`,
      [utc(ms(desdeUtc) - 3600_000), utc(ms(ateUtc) + 3600_000), desdeUtc, ateUtc]),
    d1Query(
      `SELECT utm_campaign AS camp, COALESCE(SUM(__BRL__), 0) AS bruto, COALESCE(SUM(__BRL__ * ${fracao}), 0) AS tx
       FROM purchases WHERE event_name = 'purchase' AND created_at BETWEEN ? AND ? AND utm_campaign IS NOT NULL AND utm_campaign != '' GROUP BY utm_campaign`,
      [desdeUtc, ateUtc]),
    carregarVendas(desdeUtc, ateUtc, { produto }),
  ]);

  // Campanhas que entram (as do produto escolhido, ou todas no Geral) com o gasto de cada uma.
  const gasto = new Map<string, number>();
  for (const r of gastoRows) {
    const cid = String(r.customer_id), camp = String(r.campaign_id);
    if (produto && resolvedor.produtoDe(cid, camp) !== produto) continue;
    gasto.set(camp, (gasto.get(camp) || 0) + (Number(r.cost) || 0));
  }
  const taxaDe = new Map(taxaRows.map((r) => [String(r.camp), Number(r.bruto) > 0 ? Number(r.tx) / Number(r.bruto) : 0]));
  const venda = new Map<string, { n: number; receita: number }>();
  for (const v of vendas) {
    if (!v.campanha || !gasto.has(v.campanha)) continue; // venda de campanha sem gasto conhecido fica de fora (como no Resumo)
    const c = venda.get(v.campanha) || { n: 0, receita: 0 };
    c.n++; c.receita += v.receita; venda.set(v.campanha, c);
  }

  // Páginas de cada campanha, com a fatia de visitas.
  const paginasDe = new Map<string, { host: string; visitas: number; checkouts: number; peso: number }[]>();
  for (const e of eventos) {
    const camp = String(e.camp);
    if (!gasto.has(camp)) continue;
    const lista = paginasDe.get(camp) || [];
    lista.push({ host: host(e.host), visitas: Number(e.visitas) || 0, checkouts: Number(e.checkouts) || 0, peso: Number(e.visitas) || Number(e.total) || 0 });
    paginasDe.set(camp, lista);
  }

  const acum = new Map<string, { camps: Set<string>; visitas: number; checkouts: number; vendas: number; receita: number; gasto: number; taxas: number }>();
  const pega = (h: string) => { let a = acum.get(h); if (!a) { a = { camps: new Set(), visitas: 0, checkouts: 0, vendas: 0, receita: 0, gasto: 0, taxas: 0 }; acum.set(h, a); } return a; };
  let semPaginaGasto = 0;
  for (const [camp, g] of gasto) {
    const v = venda.get(camp) || { n: 0, receita: 0 };
    const taxas = v.receita * (taxaDe.get(camp) || 0);
    const ps = (paginasDe.get(camp) || []).filter((p) => p.peso > 0);
    const somaPeso = ps.reduce((s, p) => s + p.peso, 0);
    if (!ps.length || somaPeso <= 0) {
      const a = pega(SEM_PAGINA); a.camps.add(camp); a.gasto += g; a.vendas += v.n; a.receita += v.receita; a.taxas += taxas; semPaginaGasto += g;
      continue;
    }
    for (const p of ps) {
      const f = p.peso / somaPeso;
      const a = pega(p.host); a.camps.add(camp);
      a.visitas += p.visitas; a.checkouts += p.checkouts;
      a.gasto += g * f; a.vendas += v.n * f; a.receita += v.receita * f; a.taxas += taxas * f;
    }
  }

  const linha = (pagina: string, a: { camps: Set<string> | number; visitas: number; checkouts: number; vendas: number; receita: number; gasto: number; taxas: number }): LinhaPagina => ({
    pagina, campanhas: typeof a.camps === 'number' ? a.camps : a.camps.size, visitas: a.visitas, checkouts: a.checkouts,
    vendas: a.vendas, receita: a.receita, gasto: a.gasto, taxas: a.taxas, lucro: a.receita - a.gasto - a.taxas,
    roas: a.gasto > 0 ? a.receita / a.gasto : null,
    conversaoPct: a.visitas > 0 ? (a.vendas / a.visitas) * 100 : null,
    custoPorVisita: a.visitas > 0 ? a.gasto / a.visitas : null,
    custoPorVenda: a.vendas >= 1 ? a.gasto / a.vendas : null,
    amostraPequena: a.vendas < 3 && a.gasto < 50,
  });
  const linhas = [...acum.entries()].map(([h, a]) => linha(h, a)).sort((x, y) => y.gasto - x.gasto);
  const soma = (f: (l: LinhaPagina) => number) => linhas.reduce((s, l) => s + f(l), 0);
  const total = linha('Total', {
    camps: new Set([...acum.values()].flatMap((a) => [...a.camps])).size, visitas: soma((l) => l.visitas), checkouts: soma((l) => l.checkouts),
    vendas: soma((l) => l.vendas), receita: soma((l) => l.receita), gasto: soma((l) => l.gasto), taxas: soma((l) => l.taxas),
  });

  const avisos: string[] = [];
  const brl0 = (v: number) => 'R$ ' + Math.round(v).toLocaleString('pt-BR');
  if (semPaginaGasto > 0) avisos.push(`${brl0(semPaginaGasto)} de gasto são de campanhas sem visita registrada no período (anúncio sem rastreio no site, ou o Google ainda não mandou clique): ficam em "${SEM_PAGINA}".`);
  const varias = [...paginasDe.values()].filter((l) => l.filter((p) => p.peso > 0).length > 1).length;
  if (varias > 0) avisos.push(`${varias} campanha(s) mandam para mais de uma página: o gasto, as vendas e a receita delas foram divididos pela fatia de visitas de cada página.`);
  avisos.push('Venda e gasto são ligados pela campanha, não pela página: o Google não informa o gasto por página. Use para comparar páginas que recebem campanhas diferentes.');
  return { periodo: { desde, ate }, produto, linhas, total, avisos, geradoEm: new Date().toISOString() };
}
