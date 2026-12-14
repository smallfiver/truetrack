import { d1Query } from '@/lib/d1';
import { criarResolvedorDeProduto, gaqlForAccount, listContasComHistorico, listLiveAccounts } from '@/lib/google-ads-d1';
import { carregarVendas, limitesBrt, type VendaUnica } from '@/lib/vendas-unificadas';
import { taxasDasPlataformas } from '@/lib/taxas-plataforma';

// LUCRO POR RECORTE — o gasto do Google Ads cortado por ESTADO, APARELHO, HORA, DIA DA SEMANA, IDADE e SEXO, cruzado com as vendas reais.
//
//   O que cada recorte tem (conferido na API v25 com campanha de Demand Gen, 7 dias, conta PF-290):
//     Estado    user_location_view + segments.geo_target_region      -> gasto, cliques, conversões   (venda real: sim, geo_region)
//     Aparelho  campaign + segments.device                           -> idem                         (venda real: sim, device_type)
//     Hora      cópia local upfiy_campaign_hourly (0 operações)      -> idem                         (venda real: sim, hora de Brasília)
//     Dia       a mesma cópia por hora, agrupada pela data           -> idem                         (venda real: sim)
//     Idade     age_range_view                                       -> só o que o Google registra   (a venda NÃO tem idade)
//     Sexo      gender_view                                          -> só o que o Google registra   (a venda NÃO tem sexo)
//
//   Cota do Google: Estado, Aparelho, Idade e Sexo custam 4 operações por conta e por período. A resposta fica guardada por dia
//   (uma leitura por conta, período e dia de Brasília); o botão "Atualizar do Google" só relê se a guardada tiver mais de 30 min.
//   Hora e Dia da semana saem da cópia local que o monitor da VPS mantém: não gastam cota.
//
//   Lucro = faturamento das vendas ligadas a campanha do Google − gasto − taxas e impostos ativos (mesma conta do Lucro por Produto).

export type TipoRecorte = 'estado' | 'pais' | 'aparelho' | 'hora' | 'diaSemana' | 'idade' | 'sexo';

export type LinhaRecorte = {
  chave: string;
  rotulo: string;
  gasto: number;
  cliques: number;
  impressoes: number;
  /** Conversões e valor que o GOOGLE registrou (pode diferir das vendas reais). */
  conversoesGoogle: number;
  valorGoogle: number;
  /** Venda real do rastreamento; null nos recortes que a venda não tem (idade e sexo). */
  vendas: number | null;
  faturamento: number | null;
  impostos: number | null;
  lucro: number | null;
  roas: number | null;
  cpa: number | null;
  /** Gasto e vendas pequenos demais para confiar na linha. */
  amostraPequena: boolean;
};

export type AbaRecorte = {
  linhas: LinhaRecorte[];
  total: LinhaRecorte;
  /** false = a venda não tem este dado; a aba mostra só o que o Google registra. */
  temVenda: boolean;
  /** Fonte do gasto desta aba, em português. */
  fonte: 'google' | 'copia-local';
  nota: string;
};

export type Aviso = { nivel: 'atencao' | 'info'; texto: string };

export type ContaLida = {
  customerId: string;
  rotulo: string;
  gasto: number;
  situacao: 'lida' | 'cache' | 'nao_conectada' | 'suspensa' | 'erro';
  detalhe?: string;
};

export type RecortesResposta = {
  periodo: { desde: string; ate: string };
  produto: string | null;
  produtos: string[];
  abas: Record<TipoRecorte, AbaRecorte>;
  avisos: Aviso[];
  contas: ContaLida[];
  gastoTotal: number;
  gastoLidoNoGoogle: number;
  vendas: { total: number; faturamento: number; semCampanhaDoGoogle: number; semEstado: number; semAparelho: number };
  /** Resumo do período com o gasto diário completo (cópia local), não só o que o recorte leu. */
  resumo: { gasto: number; faturamento: number; impostos: number; lucro: number; roas: number | null };
  /** Operações do Google gastas NESTA chamada (0 quando tudo veio do que estava guardado). */
  operacoesGoogle: number;
  geradoEm: string;
};

const DATA = /^\d{4}-\d{2}-\d{2}$/;

// ── Estados do Brasil ────────────────────────────────────────────────────────────────────────────────────────
// O id é o geoTargetConstants/<id> que o Google devolve em segments.geo_target_region (conferido com a consulta geo_target_constant
// país BR, tipo State: 27 resultados).
export const ESTADOS: { uf: string; nome: string; googleId: number }[] = [
  { uf: 'AC', nome: 'Acre', googleId: 21232 }, { uf: 'AL', nome: 'Alagoas', googleId: 20086 }, { uf: 'AP', nome: 'Amapá', googleId: 21226 },
  { uf: 'AM', nome: 'Amazonas', googleId: 20087 }, { uf: 'BA', nome: 'Bahia', googleId: 20088 }, { uf: 'CE', nome: 'Ceará', googleId: 20089 },
  { uf: 'DF', nome: 'Distrito Federal', googleId: 20090 }, { uf: 'ES', nome: 'Espírito Santo', googleId: 20091 }, { uf: 'GO', nome: 'Goiás', googleId: 20092 },
  { uf: 'MA', nome: 'Maranhão', googleId: 20093 }, { uf: 'MT', nome: 'Mato Grosso', googleId: 20096 }, { uf: 'MS', nome: 'Mato Grosso do Sul', googleId: 20095 },
  { uf: 'MG', nome: 'Minas Gerais', googleId: 20094 }, { uf: 'PA', nome: 'Pará', googleId: 20097 }, { uf: 'PB', nome: 'Paraíba', googleId: 20098 },
  { uf: 'PR', nome: 'Paraná', googleId: 20101 }, { uf: 'PE', nome: 'Pernambuco', googleId: 20099 }, { uf: 'PI', nome: 'Piauí', googleId: 20100 },
  { uf: 'RJ', nome: 'Rio de Janeiro', googleId: 20102 }, { uf: 'RN', nome: 'Rio Grande do Norte', googleId: 20103 }, { uf: 'RS', nome: 'Rio Grande do Sul', googleId: 20104 },
  { uf: 'RO', nome: 'Rondônia', googleId: 21227 }, { uf: 'RR', nome: 'Roraima', googleId: 21228 }, { uf: 'SC', nome: 'Santa Catarina', googleId: 20105 },
  { uf: 'SP', nome: 'São Paulo', googleId: 20106 }, { uf: 'SE', nome: 'Sergipe', googleId: 21229 }, { uf: 'TO', nome: 'Tocantins', googleId: 21230 },
];
const UF_POR_GOOGLE_ID = new Map(ESTADOS.map((e) => [String(e.googleId), e.uf]));
const NOME_POR_UF = new Map(ESTADOS.map((e) => [e.uf, e.nome]));
const semAcento = (v: string) => v.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
const UF_POR_NOME = new Map<string, string>([
  ...ESTADOS.map((e) => [semAcento(e.nome), e.uf] as [string, string]),
  ['federal district', 'DF'], ['brasilia', 'DF'],
]);
/** Nome do estado que o rastreamento guardou ("Pernambuco", "Federal District", "State of Bahia"…) -> sigla, ou null se não for estado do Brasil. */
export function ufDoNome(bruto: string | null | undefined): string | null {
  const n = semAcento(String(bruto || '')).replace(/^state of /, '');
  return UF_POR_NOME.get(n) || null;
}
// ── Países (produtos Global e LATAM) ──────────────────────────────────────────────────────────────────────────
// googleId = geoTargetConstants/<id> do país (o que o Google devolve em user_location_view.country_criterion_id);
// o código é o que o rastreamento guarda na venda (geo_country, 2 letras).
const PAISES: [string, string, number][] = [
  ['BR', 'Brasil', 2076], ['US', 'Estados Unidos', 2840], ['GB', 'Reino Unido', 2826], ['FR', 'França', 2250], ['IT', 'Itália', 2380],
  ['ES', 'Espanha', 2724], ['PT', 'Portugal', 2620], ['DE', 'Alemanha', 2276], ['CA', 'Canadá', 2124], ['AU', 'Austrália', 2036],
  ['NZ', 'Nova Zelândia', 2554], ['IE', 'Irlanda', 2372], ['ZA', 'África do Sul', 2710], ['MX', 'México', 2484], ['AR', 'Argentina', 2032],
  ['CL', 'Chile', 2152], ['CO', 'Colômbia', 2170], ['PE', 'Peru', 2604], ['VE', 'Venezuela', 2862], ['EC', 'Equador', 2218],
  ['UY', 'Uruguai', 2858], ['BO', 'Bolívia', 2068], ['PY', 'Paraguai', 2600], ['CR', 'Costa Rica', 2188], ['PA', 'Panamá', 2591],
  ['DO', 'República Dominicana', 2214], ['GT', 'Guatemala', 2320], ['HN', 'Honduras', 2340], ['SV', 'El Salvador', 2222], ['NI', 'Nicarágua', 2558],
  ['CU', 'Cuba', 2192], ['PR', 'Porto Rico', 2630], ['CH', 'Suíça', 2756], ['BE', 'Bélgica', 2056], ['NL', 'Países Baixos', 2528],
  ['AT', 'Áustria', 2040], ['SE', 'Suécia', 2752], ['PL', 'Polônia', 2616], ['AO', 'Angola', 2024], ['MZ', 'Moçambique', 2508],
  ['LU', 'Luxemburgo', 2442], ['MA', 'Marrocos', 2504], ['JP', 'Japão', 2392], ['IN', 'Índia', 2356], ['PH', 'Filipinas', 2608],
];
const PAIS_POR_ID = new Map(PAISES.map(([c, , id]) => [String(id), c]));
const NOME_PAIS = new Map(PAISES.map(([c, n]) => [c, n]));
const rotuloPais = (c: string) => (c === 'SEM' ? 'Sem país informado' : c === 'OUTROS' ? 'Outros países' : NOME_PAIS.get(c) || (c.startsWith('ID:') ? `País ${c.slice(3)}` : c));
const CHAVE_OUTROS = 'OUTROS';
const CHAVE_SEM = 'SEM';

const APARELHO_ROTULO: Record<string, string> = { mobile: 'Celular', desktop: 'Computador', tablet: 'Tablet', tv: 'TV', outro: 'Outro' };
const DEVICE_GOOGLE: Record<string, string> = { MOBILE: 'mobile', DESKTOP: 'desktop', TABLET: 'tablet', CONNECTED_TV: 'tv', OTHER: 'outro' };
const IDADE_ROTULO: Record<string, string> = {
  AGE_RANGE_18_24: '18 a 24', AGE_RANGE_25_34: '25 a 34', AGE_RANGE_35_44: '35 a 44', AGE_RANGE_45_54: '45 a 54',
  AGE_RANGE_55_64: '55 a 64', AGE_RANGE_65_UP: '65 ou mais', AGE_RANGE_UNDETERMINED: 'Idade não identificada',
};
const SEXO_ROTULO: Record<string, string> = { MALE: 'Homens', FEMALE: 'Mulheres', UNDETERMINED: 'Sexo não identificado' };
const DIAS = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];
const ORDEM_DIAS = [1, 2, 3, 4, 5, 6, 0];

// ── Leitura do Google (guardada por dia) ─────────────────────────────────────────────────────────────────────

type Medidas = { gasto: number; cliques: number; imp: number; conv: number; valor: number };
const zero = (): Medidas => ({ gasto: 0, cliques: 0, imp: 0, conv: 0, valor: 0 });
/** Por campanha e por chave do recorte. */
type PorCampanha = Map<string, Map<string, Medidas>>;
type LeituraConta = {
  geo: PorCampanha; pais: PorCampanha; aparelho: PorCampanha; idade: PorCampanha; sexo: PorCampanha;
  /** Erro por recorte (um recorte que falha não derruba os outros). */
  erros: Partial<Record<'geo' | 'aparelho' | 'idade' | 'sexo', string>>;
};
type Guardada = { at: number; dia: string; leitura: LeituraConta };
const guardadas = new Map<string, Guardada>();
const emAndamento = new Map<string, Promise<LeituraConta>>();
const MAX_GUARDADAS = 400;
const MIN_ATUALIZAR_MS = 30 * 60_000;
const VALE_MS = 24 * 3600_000;

const hojeBrt = () => new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 10);

function somar(mapa: PorCampanha, camp: string, chave: string, m: any) {
  const porChave = mapa.get(camp) || new Map<string, Medidas>();
  mapa.set(camp, porChave);
  const cur = porChave.get(chave) || zero();
  cur.gasto += Number(m?.costMicros || 0) / 1_000_000;
  cur.cliques += Number(m?.clicks || 0);
  cur.imp += Number(m?.impressions || 0);
  cur.conv += Number(m?.conversions || 0);
  cur.valor += Number(m?.conversionsValue || 0);
  porChave.set(chave, cur);
}

const METRICAS = 'metrics.cost_micros, metrics.clicks, metrics.impressions, metrics.conversions, metrics.conversions_value';

async function lerContaNoGoogle(acc: any, desde: string, ate: string, contador: { n: number }): Promise<LeituraConta> {
  const W = `segments.date BETWEEN '${desde}' AND '${ate}'`;
  const run = (q: string) => { contador.n++; return gaqlForAccount(acc, q); };
  const leitura: LeituraConta = { geo: new Map(), pais: new Map(), aparelho: new Map(), idade: new Map(), sexo: new Map(), erros: {} };
  const [geo, aparelho, idade, sexo] = await Promise.allSettled([
    run(`SELECT campaign.id, segments.geo_target_region, user_location_view.country_criterion_id, ${METRICAS} FROM user_location_view WHERE ${W}`),
    run(`SELECT campaign.id, segments.device, ${METRICAS} FROM campaign WHERE ${W}`),
    run(`SELECT campaign.id, ad_group_criterion.age_range.type, ${METRICAS} FROM age_range_view WHERE ${W}`),
    run(`SELECT campaign.id, ad_group_criterion.gender.type, ${METRICAS} FROM gender_view WHERE ${W}`),
  ]);
  const msg = (r: PromiseRejectedResult) => String(r.reason?.message || r.reason || 'erro').slice(0, 300);
  if (geo.status === 'fulfilled') for (const r of geo.value) {
    const id = String(r.segments?.geoTargetRegion || '').replace('geoTargetConstants/', '');
    somar(leitura.geo, String(r.campaign?.id), UF_POR_GOOGLE_ID.get(id) || CHAVE_OUTROS, r.metrics);
    const pid = String(r.userLocationView?.countryCriterionId || '');
    somar(leitura.pais, String(r.campaign?.id), pid ? (PAIS_POR_ID.get(pid) || `ID:${pid}`) : CHAVE_SEM, r.metrics);
  } else leitura.erros.geo = msg(geo);
  if (aparelho.status === 'fulfilled') for (const r of aparelho.value) somar(leitura.aparelho, String(r.campaign?.id), DEVICE_GOOGLE[String(r.segments?.device)] || 'outro', r.metrics);
  else leitura.erros.aparelho = msg(aparelho);
  if (idade.status === 'fulfilled') for (const r of idade.value) somar(leitura.idade, String(r.campaign?.id), String(r.adGroupCriterion?.ageRange?.type || 'AGE_RANGE_UNDETERMINED'), r.metrics);
  else leitura.erros.idade = msg(idade);
  if (sexo.status === 'fulfilled') for (const r of sexo.value) somar(leitura.sexo, String(r.campaign?.id), String(r.adGroupCriterion?.gender?.type || 'UNDETERMINED'), r.metrics);
  else leitura.erros.sexo = msg(sexo);
  // Tudo falhou: devolve como erro da conta (a tela mostra o motivo e a conta não fica "guardada" como se estivesse lida).
  if (Object.keys(leitura.erros).length === 4) throw new Error(leitura.erros.geo || 'Falha ao ler o Google');
  return leitura;
}

async function leituraDaConta(acc: any, desde: string, ate: string, forcar: boolean, contador: { n: number }): Promise<{ leitura: LeituraConta; doCache: boolean }> {
  const chave = `${acc.customerId}|${desde}|${ate}`;
  const hoje = hojeBrt();
  const g = guardadas.get(chave);
  if (g && g.dia === hoje && Date.now() - g.at < VALE_MS && (!forcar || Date.now() - g.at < MIN_ATUALIZAR_MS)) return { leitura: g.leitura, doCache: true };
  let p = emAndamento.get(chave);
  if (!p) {
    p = lerContaNoGoogle(acc, desde, ate, contador)
      .then((l) => {
        if (guardadas.size >= MAX_GUARDADAS) guardadas.clear();
        // Só guarda leitura completa: com erro em algum recorte, a próxima abertura tenta de novo.
        if (Object.keys(l.erros).length === 0) guardadas.set(chave, { at: Date.now(), dia: hoje, leitura: l });
        return l;
      })
      .finally(() => { emAndamento.delete(chave); });
    emAndamento.set(chave, p);
  }
  return { leitura: await p, doCache: false };
}

/** Roda `fn` em todos os itens, no máximo `limite` ao mesmo tempo (poupa o Google de rajada). */
async function emLotes<T, R>(itens: T[], limite: number, fn: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(itens.length);
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(limite, itens.length) }, async () => {
    while (i < itens.length) { const k = i++; out[k] = await fn(itens[k]); }
  }));
  return out;
}

// ── Montagem das linhas ──────────────────────────────────────────────────────────────────────────────────────

type Imposto = { rate: number; base: string };
type Acum = Medidas & { vendas: number; fat: number; taxaPlat: number };
const acumZero = (): Acum => ({ ...zero(), vendas: 0, fat: 0, taxaPlat: 0 });

function linhaDe(chave: string, rotulo: string, a: Acum, temVenda: boolean, impostos: Imposto[]): LinhaRecorte {
  // "Impostos" = impostos/taxas cadastrados na tela Dinheiro + a taxa da plataforma de pagamento (FIN_FEE_<plataforma>) das vendas.
  const taxas = temVenda ? impostos.reduce((s, t) => s + (t.base === 'spending' ? a.gasto : a.fat) * t.rate, 0) + a.taxaPlat : null;
  const lucro = temVenda ? a.fat - a.gasto - (taxas || 0) : null;
  return {
    chave, rotulo, gasto: a.gasto, cliques: a.cliques, impressoes: a.imp, conversoesGoogle: a.conv, valorGoogle: a.valor,
    vendas: temVenda ? a.vendas : null,
    faturamento: temVenda ? a.fat : null,
    impostos: taxas,
    lucro,
    roas: temVenda && a.gasto > 0 ? a.fat / a.gasto : null,
    cpa: temVenda ? (a.vendas > 0 ? a.gasto / a.vendas : null) : a.conv > 0 ? a.gasto / a.conv : null,
    amostraPequena: temVenda ? a.vendas < 3 && a.gasto < 50 : a.conv < 3 && a.gasto < 50,
  };
}

function montarAba(opts: {
  chaves: { chave: string; rotulo: string }[];
  google: Map<string, Medidas>;
  vendas: Map<string, { n: number; fat: number; tx: number }> | null;
  impostos: Imposto[];
  fonte: AbaRecorte['fonte'];
  nota: string;
  /** Chaves que só existem se tiverem gasto ou venda (ex.: "Outros países", "Sem estado informado"). */
  soSeTiver?: Set<string>;
  ordem?: 'gasto' | 'fixa';
}): AbaRecorte {
  const temVenda = !!opts.vendas;
  const linhas: LinhaRecorte[] = [];
  const total = acumZero();
  for (const { chave, rotulo } of opts.chaves) {
    const g = opts.google.get(chave);
    const v = opts.vendas?.get(chave);
    const a: Acum = { ...(g || zero()), vendas: v?.n || 0, fat: v?.fat || 0, taxaPlat: v?.tx || 0 };
    const vazio = a.gasto === 0 && a.cliques === 0 && a.vendas === 0 && a.conv === 0;
    if (vazio && opts.soSeTiver?.has(chave)) continue;
    for (const k of ['gasto', 'cliques', 'imp', 'conv', 'valor', 'vendas', 'fat', 'taxaPlat'] as const) total[k] += a[k];
    linhas.push(linhaDe(chave, rotulo, a, temVenda, opts.impostos));
  }
  if (opts.ordem !== 'fixa') linhas.sort((x, y) => y.gasto - x.gasto || (y.faturamento || 0) - (x.faturamento || 0));
  return { linhas, total: linhaDe('total', 'Total', total, temVenda, opts.impostos), temVenda, fonte: opts.fonte, nota: opts.nota };
}

function juntar(destino: Map<string, Medidas>, origem: Map<string, Medidas> | undefined) {
  if (!origem) return;
  for (const [k, m] of origem) {
    const d = destino.get(k) || zero();
    d.gasto += m.gasto; d.cliques += m.cliques; d.imp += m.imp; d.conv += m.conv; d.valor += m.valor;
    destino.set(k, d);
  }
}

// ── Função principal ─────────────────────────────────────────────────────────────────────────────────────────

export async function analisarRecortes(opts: { produto?: string | null; desde: string; ate: string; forcar?: boolean }): Promise<RecortesResposta> {
  const { desde, ate } = opts;
  if (!DATA.test(desde) || !DATA.test(ate)) throw new Error('Data inválida.');
  const produto = opts.produto || null;
  const contador = { n: 0 };
  const { desdeUtc, ateUtc } = limitesBrt(desde, ate);

  const [contasHist, resolvedor, gastoCamp, horaRows, diaRows, metaRows, impostoRows, vendasUnicas, linhasCompra] = await Promise.all([
    listContasComHistorico(),
    criarResolvedorDeProduto(),
    d1Query('SELECT customer_id, campaign_id, SUM(cost) AS cost FROM upfiy_campaign_daily WHERE date BETWEEN ? AND ? GROUP BY customer_id, campaign_id', [desde, ate]),
    d1Query('SELECT customer_id, campaign_id, hour, SUM(cost) AS cost, SUM(clicks) AS clicks, SUM(impressions) AS imp, SUM(conversions) AS conv, SUM(conv_value) AS valor FROM upfiy_campaign_hourly WHERE date BETWEEN ? AND ? GROUP BY customer_id, campaign_id, hour', [desde, ate]).catch(() => [] as any[]),
    d1Query('SELECT customer_id, campaign_id, date, SUM(cost) AS cost, SUM(clicks) AS clicks, SUM(impressions) AS imp, SUM(conversions) AS conv, SUM(conv_value) AS valor FROM upfiy_campaign_hourly WHERE date BETWEEN ? AND ? GROUP BY customer_id, campaign_id, date', [desde, ate]).catch(() => [] as any[]),
    d1Query('SELECT DISTINCT campaign_id FROM upfiy_campaign_meta'),
    d1Query('SELECT rate, calculation_base FROM upfiy_tax_configs WHERE is_active = 1').catch(() => [] as any[]),
    carregarVendas(desdeUtc, ateUtc),
    d1Query(
      `SELECT id, device_type, geo_region, geo_country, LOWER(COALESCE(platform, '')) AS platform FROM purchases WHERE event_name = 'purchase' AND created_at BETWEEN ? AND ?`,
      [desdeUtc, ateUtc]),
  ]);
  const taxasPlat = await taxasDasPlataformas();
  const impostos: Imposto[] = impostoRows.map((r) => ({ rate: Number(r.rate) / 100, base: String(r.calculation_base || '') }));
  const campanhasDoGoogle = new Set(metaRows.map((r) => String(r.campaign_id)));
  const rotuloConta = new Map(contasHist.map((c) => [c.customerId, c.label]));
  const conectada = new Map(contasHist.map((c) => [c.customerId, c.conectada]));

  // Campanhas que entram: as do produto escolhido (ou todas as que têm produto, no Geral).
  const entra = (cid: string, camp: string) => {
    const dono = resolvedor.produtoDe(cid, camp);
    return produto ? dono === produto : true;
  };
  const produtosComGasto = new Set<string>();
  for (const r of gastoCamp) { const d = resolvedor.produtoDe(String(r.customer_id), String(r.campaign_id)); if (d && Number(r.cost) > 0) produtosComGasto.add(d); }

  // Gasto por conta (cópia local) das campanhas que entram
  const gastoPorConta = new Map<string, number>();
  const campanhasPorConta = new Map<string, Set<string>>();
  for (const r of gastoCamp) {
    const cid = String(r.customer_id), camp = String(r.campaign_id);
    if (!entra(cid, camp) || !(Number(r.cost) > 0)) continue;
    gastoPorConta.set(cid, (gastoPorConta.get(cid) || 0) + Number(r.cost));
    const s = campanhasPorConta.get(cid) || new Set<string>(); s.add(camp); campanhasPorConta.set(cid, s);
  }
  const gastoTotal = [...gastoPorConta.values()].reduce((a, b) => a + b, 0);

  // ── Google: Estado, Aparelho, Idade, Sexo ──
  const vivas = new Map((await listLiveAccounts()).map((a: any) => [a.customerId, a]));
  const contas: ContaLida[] = [];
  const alvo: any[] = [];
  for (const [cid, gasto] of [...gastoPorConta.entries()].sort((a, b) => b[1] - a[1])) {
    const rotulo = rotuloConta.get(cid) || cid;
    if (vivas.has(cid)) alvo.push(vivas.get(cid));
    else contas.push({ customerId: cid, rotulo, gasto, situacao: conectada.get(cid) ? 'suspensa' : 'nao_conectada' });
  }
  const gEstado = new Map<string, Medidas>(), gPais = new Map<string, Medidas>(), gAparelho = new Map<string, Medidas>(), gIdade = new Map<string, Medidas>(), gSexo = new Map<string, Medidas>();
  let gastoLido = 0;
  const falhas: string[] = [];
  const lidas = await emLotes(alvo, 5, async (acc) => {
    try { return { acc, ...(await leituraDaConta(acc, desde, ate, !!opts.forcar, contador)), erro: null as string | null }; }
    catch (e: any) { return { acc, leitura: null as LeituraConta | null, doCache: false, erro: String(e?.message || e).slice(0, 300) }; }
  });
  for (const r of lidas) {
    const cid = String(r.acc.customerId);
    const gasto = gastoPorConta.get(cid) || 0;
    if (!r.leitura) { contas.push({ customerId: cid, rotulo: r.acc.label || cid, gasto, situacao: 'erro', detalhe: r.erro || undefined }); continue; }
    contas.push({ customerId: cid, rotulo: r.acc.label || cid, gasto, situacao: r.doCache ? 'cache' : 'lida', detalhe: Object.values(r.leitura.erros)[0] });
    for (const [rec, nome] of [['geo', 'estado'], ['aparelho', 'aparelho'], ['idade', 'idade'], ['sexo', 'sexo']] as const) {
      if (r.leitura.erros[rec]) falhas.push(`${r.acc.label || cid} (${nome}): ${r.leitura.erros[rec]}`);
    }
    const camps = campanhasPorConta.get(cid) || new Set<string>();
    for (const camp of camps) {
      juntar(gEstado, r.leitura.geo.get(camp));
      juntar(gPais, r.leitura.pais.get(camp));
      juntar(gAparelho, r.leitura.aparelho.get(camp));
      juntar(gIdade, r.leitura.idade.get(camp));
      juntar(gSexo, r.leitura.sexo.get(camp));
      // Gasto que o Google não colocou em nenhum estado (ex.: local não identificado): fica numa linha à parte, sem sumir.
      const totalCamp = [...(r.leitura.aparelho.get(camp)?.values() || [])].reduce((s, m) => s + m.gasto, 0);
      const estCamp = [...(r.leitura.geo.get(camp)?.values() || [])].reduce((s, m) => s + m.gasto, 0);
      gastoLido += totalCamp;
      if (!r.leitura.erros.geo && !r.leitura.erros.aparelho && totalCamp - estCamp > 0.005) {
        const cur = gEstado.get(CHAVE_SEM) || zero(); cur.gasto += totalCamp - estCamp; gEstado.set(CHAVE_SEM, cur);
      }
    }
  }

  // ── Cópia local por hora: Hora e Dia da semana (inclui conta sem login, suspensa ou fora do alcance) ──
  const gHora = new Map<string, Medidas>(), gDia = new Map<string, Medidas>();
  const somaLocal = (dest: Map<string, Medidas>, chave: string, r: any) => {
    const cur = dest.get(chave) || zero();
    cur.gasto += Number(r.cost) || 0; cur.cliques += Number(r.clicks) || 0; cur.imp += Number(r.imp) || 0; cur.conv += Number(r.conv) || 0; cur.valor += Number(r.valor) || 0;
    dest.set(chave, cur);
  };
  let gastoHoraLocal = 0;
  for (const r of horaRows) if (entra(String(r.customer_id), String(r.campaign_id))) { somaLocal(gHora, String(Number(r.hour)), r); gastoHoraLocal += Number(r.cost) || 0; }
  for (const r of diaRows) if (entra(String(r.customer_id), String(r.campaign_id))) somaLocal(gDia, String(new Date(String(r.date) + 'T12:00:00Z').getUTCDay()), r);
  const inicioHora = String((await d1Query('SELECT MIN(date) AS d FROM upfiy_campaign_hourly').catch(() => [] as any[]))[0]?.d || '') || null;

  // ── Vendas reais ──
  const compra = new Map<number, { device: string | null; regiao: string | null; pais: string | null; plataforma: string }>(
    linhasCompra.map((r) => [Number(r.id), { device: r.device_type ? String(r.device_type) : null, regiao: r.geo_region ? String(r.geo_region) : null, pais: r.geo_country ? String(r.geo_country).toUpperCase() : null, plataforma: String(r.platform || '') }]));
  type SomaVenda = { n: number; fat: number; tx: number };
  const vEstado = new Map<string, SomaVenda>(), vPais = new Map<string, SomaVenda>(), vAparelho = new Map<string, SomaVenda>();
  const vHora = new Map<string, SomaVenda>(), vDia = new Map<string, SomaVenda>();
  // tx = taxa da plataforma de pagamento sobre essa venda (a plataforma do próprio pedido; sem taxa configurada = 0).
  let txVenda = 0;
  const soma = (m: Map<string, SomaVenda>, k: string, fat: number) => { const c = m.get(k) || { n: 0, fat: 0, tx: 0 }; c.n++; c.fat += fat; c.tx += txVenda; m.set(k, c); };
  const cont = { total: 0, fat: 0, tx: 0, semCampanha: 0, semEstado: 0, semAparelho: 0 };
  for (const v of vendasUnicas as VendaUnica[]) {
    if (produto && v.produto !== produto) continue;
    if (!produto && !v.produto) continue;
    if (!v.campanha || !campanhasDoGoogle.has(v.campanha)) { cont.semCampanha++; continue; }
    cont.total++; cont.fat += v.receita;
    const info = compra.get(v.id);
    txVenda = v.receita * ((taxasPlat[info?.plataforma || ''] || 0) / 100);
    cont.tx += txVenda;
    // país (o código de 2 letras que o rastreamento guardou na venda)
    soma(vPais, info?.pais || CHAVE_SEM, v.receita);
    // estado
    const uf = ufDoNome(info?.regiao);
    if (uf) soma(vEstado, uf, v.receita);
    else if (info?.pais && info.pais !== 'BR') soma(vEstado, CHAVE_OUTROS, v.receita);
    else if (info?.regiao) soma(vEstado, CHAVE_OUTROS, v.receita); // tem região, mas não é estado do Brasil
    else { soma(vEstado, CHAVE_SEM, v.receita); cont.semEstado++; }
    // aparelho
    const d = (info?.device || '').toLowerCase();
    if (!d) { soma(vAparelho, CHAVE_SEM, v.receita); cont.semAparelho++; }
    else soma(vAparelho, d === 'mobile' || d === 'desktop' || d === 'tablet' ? d : 'outro', v.receita);
    // hora e dia: sempre na hora de Brasília (a mesma do Google nas contas)
    const brt = new Date(Date.parse(v.at.replace(' ', 'T') + 'Z') - 3 * 3600_000);
    soma(vHora, String(brt.getUTCHours()), v.receita);
    soma(vDia, String(brt.getUTCDay()), v.receita);
  }

  const chavesPais = [...new Set([...gPais.keys(), ...vPais.keys()])].map((chave) => ({ chave, rotulo: rotuloPais(chave) }));
  const abas: Record<TipoRecorte, AbaRecorte> = {
    pais: montarAba({
      chaves: chavesPais, google: gPais, vendas: vPais, impostos, fonte: 'google', soSeTiver: new Set(chavesPais.map((c) => c.chave)),
      nota: 'Gasto: país onde a pessoa estava quando viu o anúncio (Google). Venda: país guardado no rastreamento (geo_country). Serve para produto Global e LATAM; no Brasil quase tudo cai em Brasil.',
    }),
    estado: montarAba({
      chaves: [...ESTADOS.map((e) => ({ chave: e.uf, rotulo: e.nome })), { chave: CHAVE_OUTROS, rotulo: 'Outros países' }, { chave: CHAVE_SEM, rotulo: 'Sem estado informado' }],
      google: gEstado, vendas: vEstado, impostos, fonte: 'google', soSeTiver: new Set([CHAVE_OUTROS, CHAVE_SEM]),
      nota: 'Gasto: onde a pessoa estava quando viu o anúncio (Google). Venda: estado guardado no rastreamento (geo_region).',
    }),
    aparelho: montarAba({
      chaves: [...Object.entries(APARELHO_ROTULO).map(([chave, rotulo]) => ({ chave, rotulo })), { chave: CHAVE_SEM, rotulo: 'Sem aparelho informado' }],
      google: gAparelho, vendas: vAparelho, impostos, fonte: 'google', soSeTiver: new Set(['tablet', 'tv', 'outro', CHAVE_SEM]),
      nota: 'Gasto: aparelho que o Google registrou. Venda: aparelho guardado no rastreamento (device_type).',
    }),
    hora: montarAba({
      chaves: Array.from({ length: 24 }, (_, h) => ({ chave: String(h), rotulo: `${String(h).padStart(2, '0')}h às ${String((h + 1) % 24).padStart(2, '0')}h` })),
      google: gHora, vendas: vHora, impostos, fonte: 'copia-local', ordem: 'fixa',
      nota: 'Tudo na hora de Brasília. Gasto vem da cópia por hora que o monitor guarda (não gasta cota do Google). A venda cai na hora da compra; a conversão do Google cai na hora do clique.',
    }),
    diaSemana: montarAba({
      chaves: ORDEM_DIAS.map((d) => ({ chave: String(d), rotulo: DIAS[d] })),
      google: gDia, vendas: vDia, impostos, fonte: 'copia-local', ordem: 'fixa',
      nota: 'Dia da semana em Brasília, pela cópia por hora do monitor (não gasta cota do Google).',
    }),
    idade: montarAba({
      chaves: Object.entries(IDADE_ROTULO).map(([chave, rotulo]) => ({ chave, rotulo })),
      google: gIdade, vendas: null, impostos, fonte: 'google', ordem: 'fixa', soSeTiver: new Set(['AGE_RANGE_UNDETERMINED']),
      nota: 'A venda não guarda a idade de quem comprou. Aqui só aparece o que o Google registrou: gasto, cliques e conversões. Não dá para calcular lucro por idade.',
    }),
    sexo: montarAba({
      chaves: Object.entries(SEXO_ROTULO).map(([chave, rotulo]) => ({ chave, rotulo })),
      google: gSexo, vendas: null, impostos, fonte: 'google', ordem: 'fixa', soSeTiver: new Set(['UNDETERMINED']),
      nota: 'A venda não guarda o sexo de quem comprou. Aqui só aparece o que o Google registrou: gasto, cliques e conversões. Não dá para calcular lucro por sexo.',
    }),
  };

  // ── Avisos ──
  const avisos: Aviso[] = [];
  const brl0 = (v: number) => 'R$ ' + Math.round(v).toLocaleString('pt-BR');
  const semLeitura = contas.filter((c) => c.situacao === 'nao_conectada' || c.situacao === 'suspensa');
  if (semLeitura.length) {
    const soma$ = semLeitura.reduce((s, c) => s + c.gasto, 0);
    avisos.push({ nivel: 'atencao', texto: `${semLeitura.length} conta(s) com gasto de ${brl0(soma$)} não estão conectadas (ou estão suspensas): ${semLeitura.slice(0, 6).map((c) => c.rotulo).join(', ')}${semLeitura.length > 6 ? '…' : ''}. Esse gasto NÃO entra em Estado, Aparelho, Idade e Sexo, só em Hora e Dia da semana (cópia local).` });
  }
  for (const c of contas.filter((c) => c.situacao === 'erro')) avisos.push({ nivel: 'atencao', texto: `Não consegui ler a conta ${c.rotulo} no Google (${brl0(c.gasto)} de gasto): ${(c.detalhe || 'erro desconhecido').replace(/[.]$/, "")}. O gasto dela não entra em Estado, Aparelho, Idade e Sexo.` });
  for (const f of falhas) avisos.push({ nivel: 'atencao', texto: `Recorte incompleto: ${f}` });
  if (gastoTotal > 0 && gastoLido > 0 && gastoLido < gastoTotal * 0.95) avisos.push({ nivel: 'atencao', texto: `Estado, Aparelho, Idade e Sexo cobrem ${Math.round((gastoLido / gastoTotal) * 100)}% do gasto do período (${brl0(gastoLido)} de ${brl0(gastoTotal)}). O restante é de conta sem leitura.` });
  if (cont.semEstado > 0) avisos.push({ nivel: 'info', texto: `${cont.semEstado} venda(s) sem estado no rastreamento: ficam em "Sem estado informado". Pode distorcer o lucro dos estados.` });
  if (cont.semAparelho > 0) avisos.push({ nivel: 'info', texto: `${cont.semAparelho} venda(s) sem aparelho no rastreamento: ficam em "Sem aparelho informado".` });
  if (cont.semCampanha > 0) avisos.push({ nivel: 'info', texto: `${cont.semCampanha} venda(s) do período não vieram de campanha do Google conhecida (orgânico, outra origem ou sem rastreio) e ficaram de fora do faturamento.` });
  if (inicioHora && inicioHora > desde) avisos.push({ nivel: 'info', texto: `A cópia por hora só tem dados a partir de ${inicioHora}: Hora e Dia da semana não cobrem o período inteiro.` });
  if (gastoHoraLocal > 0 && gastoTotal > 0 && Math.abs(gastoHoraLocal - gastoTotal) > gastoTotal * 0.1) avisos.push({ nivel: 'info', texto: `O gasto por hora (${brl0(gastoHoraLocal)}) difere do gasto diário (${brl0(gastoTotal)}) em mais de 10%: a cópia por hora pode estar incompleta neste período.` });

  return {
    periodo: { desde, ate },
    produto,
    produtos: [...produtosComGasto].sort(),
    abas,
    avisos,
    contas: contas.sort((a, b) => b.gasto - a.gasto),
    gastoTotal,
    gastoLidoNoGoogle: gastoLido,
    vendas: { total: cont.total, faturamento: cont.fat, semCampanhaDoGoogle: cont.semCampanha, semEstado: cont.semEstado, semAparelho: cont.semAparelho },
    resumo: (() => { const imp = impostos.reduce((s, t) => s + (t.base === 'spending' ? gastoTotal : cont.fat) * t.rate, 0) + cont.tx; return { gasto: gastoTotal, faturamento: cont.fat, impostos: imp, lucro: cont.fat - gastoTotal - imp, roas: gastoTotal > 0 ? cont.fat / gastoTotal : null }; })(),
    operacoesGoogle: contador.n,
    geradoEm: new Date().toISOString(),
  };
}

