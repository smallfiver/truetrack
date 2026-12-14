/**
 * Câmbio para somar faturamento de moedas diferentes.
 *
 * As vendas chegam na moeda da plataforma: BRL no Brasil, USD no LATAM, EUR na
 * Itália (purchases.currency). Somar direto como real subestima o faturamento —
 * e o ROAS junto.
 *
 * Duas fontes, nesta ordem, porque uma só falha: a AwesomeAPI tem cota gratuita
 * e já voltou 429 em produção (o painel ficou com a cotação velha sem avisar);
 * a open.er-api entrega todas as moedas numa chamada e não pede chave. Se as
 * duas falharem, vale a última cotação guardada no banco.
 *
 * Limite conhecido: a conversão usa a cotação de HOJE, inclusive para venda
 * antiga. O faturamento do mês passado em dólar muda um pouco quando o dólar
 * muda. Guardar a cotação do dia da venda exigiria gravá-la na linha da compra.
 */
import { d1Query } from './d1';

/** Moedas que convertemos. BRL fica de fora: é a moeda base. */
const MOEDAS = ['USD', 'EUR'] as const;
type Moeda = (typeof MOEDAS)[number];

const PADRAO: Record<Moeda, number> = { USD: 5.4, EUR: 5.9 };
const LIMITES: Record<Moeda, [number, number]> = { USD: [1, 20], EUR: [1, 25] };
const valida = (m: Moeda, v: unknown) => Number(v) > LIMITES[m][0] && Number(v) < LIMITES[m][1];

let cache: { taxas: Record<Moeda, number>; at: number } | null = null;

/** Fonte 1: AwesomeAPI, em tempo real, uma chamada por moeda (cota gratuita limitada). */
async function daAwesome(): Promise<Partial<Record<Moeda, number>>> {
  const out: Partial<Record<Moeda, number>> = {};
  await Promise.all(MOEDAS.map(async (m) => {
    try {
      const res = await fetch(`https://economia.awesomeapi.com.br/json/last/${m}-BRL`, { signal: AbortSignal.timeout(5000), cache: 'no-store' });
      const v = Number((await res.json())?.[`${m}BRL`]?.bid);
      if (valida(m, v)) out[m] = v;
    } catch { /* sem internet, cota estourada ou fora do ar */ }
  }));
  return out;
}

/** Fonte 2: open.er-api, todas as moedas numa chamada só, sem chave. */
async function daErApi(): Promise<Partial<Record<Moeda, number>>> {
  try {
    const res = await fetch('https://open.er-api.com/v6/latest/USD', { signal: AbortSignal.timeout(6000), cache: 'no-store' });
    const r = (await res.json())?.rates || {};
    const usd = Number(r.BRL);
    const eur = Number(r.EUR) > 0 ? usd / Number(r.EUR) : NaN; // USD→BRL ÷ USD→EUR
    const out: Partial<Record<Moeda, number>> = {};
    if (valida('USD', usd)) out.USD = usd;
    if (valida('EUR', eur)) out.EUR = eur;
    return out;
  } catch {
    return {};
  }
}

async function taxas(): Promise<Record<Moeda, number>> {
  // 5 min em memória (por instância do servidor) — perto de tempo real pra decisão de
  // negócio (lucro/pulso do dia), sem bater na API de câmbio a cada requisição da tela.
  if (cache && Date.now() - cache.at < 5 * 60_000) return cache.taxas;

  let novas = await daAwesome();
  if (MOEDAS.some((m) => novas[m] == null)) novas = { ...(await daErApi()), ...novas };

  // O que veio de fora fica guardado; o que faltou vem da última cotação salva.
  const salvas = new Map(
    (await d1Query(`SELECT key, value FROM kv_config WHERE key IN (${MOEDAS.map(() => '?').join(',')})`, MOEDAS.map((m) => `${m}_BRL`)).catch(() => []))
      .map((r) => [String(r.key), Number(r.value)])
  );
  const t = {} as Record<Moeda, number>;
  for (const m of MOEDAS) {
    if (novas[m] != null) {
      t[m] = novas[m]!;
      d1Query('INSERT OR REPLACE INTO kv_config (key, value, updated_at) VALUES (?, ?, CURRENT_TIMESTAMP)', [`${m}_BRL`, String(t[m])]).catch(() => {});
    } else {
      const guardada = salvas.get(`${m}_BRL`);
      t[m] = valida(m, guardada) ? guardada! : PADRAO[m];
    }
  }
  cache = { taxas: t, at: Date.now() };
  return t;
}

/** Cotação do dólar — usada onde só o dólar importa. */
export async function usdBrl(): Promise<number> {
  return (await taxas()).USD;
}

/** Todas as cotações em uso, para uma tela mostrar de quando são. */
export async function cotacoes(): Promise<Record<Moeda, number>> {
  return taxas();
}

/**
 * Expressão SQL do valor já em reais. A cotação entra como número, nunca como
 * texto vindo do usuário. Moeda desconhecida vale 1:1 com o real — melhor somar
 * a menos do que inventar uma cotação.
 */
export async function brlSql(value = 'value', currency = 'currency'): Promise<string> {
  const t = await taxas();
  const casos = MOEDAS.map((m) => `WHEN ${currency} = '${m}' THEN ${t[m].toFixed(4)}`).join(' ');
  return `(${value} * CASE ${casos} ELSE 1 END)`;
}

/**
 * Converte um valor da moeda da venda para a moeda de EXIBIÇÃO do dashboard
 * (Avançado → Editar → Moeda). Só USD/EUR/BRL têm cotação; outra moeda volta
 * como veio (valor e moeda originais), em vez de inventar um número.
 */
export async function converterMoeda(valor: number, de: string, para: string): Promise<{ valor: number; moeda: string }> {
  const d = String(de || 'BRL').toUpperCase(), p = String(para || 'BRL').toUpperCase();
  if (d === p) return { valor, moeda: p };
  const t = await taxas();
  const paraBrl = (m: string) => (m === 'BRL' ? 1 : (t as Record<string, number>)[m]);
  const a = paraBrl(d), b = paraBrl(p);
  if (!a || !b) return { valor, moeda: d };
  return { valor: (valor * a) / b, moeda: p };
}

/** "R$ 141,32", "€ 19,90", "US$ 19,90" — formato pt-BR na moeda pedida. */
export function formatarMoeda(valor: number, moeda: string): string {
  try { return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: moeda }).format(valor); } catch { return `${moeda} ${valor.toFixed(2)}`; }
}

/**
 * Moeda de exibição configurada para UM produto (Avançado → Editar → Moeda,
 * PROD_CFG:<produto>.exibicao.moeda). 'BRL' se não tiver config salva.
 * Usar nas telas que abrem dentro de UM produto só (Funil, Lucro Real, Vendas
 * Rastreadas, Relatórios, Ao Vivo...). Telas que somam VÁRIOS produtos (Dash
 * Geral) continuam sempre em BRL — não dá pra somar moedas diferentes numa
 * linha só sem escolher uma moeda comum.
 */
export async function moedaDoProduto(produto: string | null): Promise<string> {
  if (!produto) return 'BRL';
  try {
    const rows = await d1Query("SELECT value FROM kv_config WHERE key = ?", [`PROD_CFG:${produto}`]);
    const moeda = JSON.parse(rows[0]?.value || '{}')?.exibicao?.moeda;
    return typeof moeda === 'string' && /^[A-Z]{3}$/.test(moeda) ? moeda : 'BRL';
  } catch {
    return 'BRL';
  }
}
