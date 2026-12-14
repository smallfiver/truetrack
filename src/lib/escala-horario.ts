import { d1Query } from '@/lib/d1';
import { criarResolvedorDeProduto, listConnectedAccounts } from '@/lib/google-ads-d1';
import { listarProdutos } from '@/lib/produtos';
import { carregarVendas, limitesBrt } from '@/lib/vendas-unificadas';

// RADAR DE ESCALA POR HORÁRIO — quando cada produto gasta, converte e vende, na HORA LOCAL do mercado dele.
//
//   Fonte: upfiy_campaign_hourly (o monitor da VPS guarda gasto/cliques/conversões por campanha e por hora; a hora do Google vem no fuso da
//   conta = Brasília). A conversão do Google cai na hora do CLIQUE que gerou a venda — é a hora que importa para escalar.
//   Janelas de 3 h (24 horas soltas dão amostra pequena demais). Cada janela leva o nº de conversões e um selo de CONFIANÇA; sem amostra
//   suficiente não vira recomendação. A mesma regra roda no monitor (vps-ads-monitor/monitor.py, radar_analisar): se mudar uma, mude a outra.

export const BLOCO_H = 3;
export const DIAS_PADRAO = 14;

type Mercado = { mercado: string; tz: string; flag: string };
const MERCADO_BRASIL: Mercado = { mercado: 'Brasil', tz: 'America/Sao_Paulo', flag: '🇧🇷' };
const MERCADOS_PADRAO: Record<string, Mercado> = {
  'MM-ITALIANO': { mercado: 'Itália', tz: 'Europe/Rome', flag: '🇮🇹' },
  'PD10-HONEY PROTOCOLO FRANCES': { mercado: 'França', tz: 'Europe/Paris', flag: '🇫🇷' },
  'El Capítulo Prohibido de los 3 Arcángeles': { mercado: 'LATAM', tz: 'America/Mexico_City', flag: '🌎' },
  'ORG LATAM': { mercado: 'LATAM', tz: 'America/Mexico_City', flag: '🌎' },
  'Genesis Protocol EN': { mercado: 'EUA', tz: 'America/New_York', flag: '🇺🇸' },
  'Protocolo Genesis EN': { mercado: 'EUA', tz: 'America/New_York', flag: '🇺🇸' },
};

export type Confianca = 'alta' | 'média' | 'baixa' | 'insuficiente';
export const confianca = (conv: number): Confianca => (conv >= 30 ? 'alta' : conv >= 15 ? 'média' : conv >= 5 ? 'baixa' : 'insuficiente');

export type Bloco = {
  ini: number; fim: number; gasto: number; conv: number; valor: number; cliques: number; cpa: number | null; roas: number | null;
  confianca: Confianca; partGasto: number; partConv: number; vendasReais: number;
  status: 'quente' | 'fria' | 'normal' | 'sem_amostra';
};
/**
 * VEREDITO por produto: escalar, manter ou reduzir — decidido pelos ÚLTIMOS 3 DIAS FECHADOS (hoje não entra: as conversões do dia ainda
 * estão chegando). Régua do dia: bom = ROAS ≥ 1,2 (e CPA dentro da meta, se houver); ruim = ROAS < 0,8, CPA 30% acima da meta ou gasto sem
 * conversão; o resto é médio; gasto < R$ 30 = sem dado. Só decide com pelo menos R$ 150 gastos e 8 conversões nos 3 dias.
 */
export type StatusDia = 'bom' | 'medio' | 'ruim' | 'sem_dado';
export type Tot = { gasto: number; conv: number; valor: number };
export type DiaEscala = Tot & { data: string; dow: number; cpa: number | null; roas: number | null; status: StatusDia; parcial: boolean };
export type SemanaEscala = Tot & { dow: number; cpa: number | null; roas: number | null; status: StatusDia };
export type Veredito = { tipo: 'escalar' | 'manter' | 'reduzir' | 'sem_dado'; titulo: string; resumo: string; acao: string; motivos: string[] };

export function classificarDia(t: Tot, metaCpa: number | null, minGasto = 30): StatusDia {
  if (t.gasto < minGasto) return 'sem_dado';
  const roas = t.valor / t.gasto;
  const cpa = t.conv > 0 ? t.gasto / t.conv : null;
  if (roas < 0.8 || (metaCpa && cpa != null && cpa > metaCpa * 1.3) || (t.conv === 0 && t.gasto >= Math.max(60, (metaCpa || 0) * 1.5))) return 'ruim';
  if (roas >= 1.2 && (!metaCpa || (cpa != null && cpa <= metaCpa * 1.05))) return 'bom';
  return 'medio';
}
const roasTxt = (v: number) => v.toFixed(2).replace('.', ',') + 'x';
const brlTxt = (v: number) => 'R$ ' + Math.round(v).toLocaleString('pt-BR');

export function montarVeredito(dias: DiaEscala[], metaCpa: number | null): Veredito {
  const ult3 = dias.filter((d) => !d.parcial).slice(-3);
  const t = ult3.reduce((s, d) => ({ gasto: s.gasto + d.gasto, conv: s.conv + d.conv, valor: s.valor + d.valor }), { gasto: 0, conv: 0, valor: 0 });
  const hoje = dias.find((d) => d.parcial && d.gasto >= 30);
  const nota = hoje ? [`Hoje até agora: ${brlTxt(hoje.gasto)} gastos, ${Math.round(hoje.conv)} conv, ROAS ${roasTxt(hoje.valor / hoje.gasto)} (parcial — as conversões do dia ainda chegam)`] : [];
  // Gastou muito e voltou pouco (ou nada): já é evidência de prejuízo, mesmo com poucas conversões — para "reduzir" não precisa de amostra grande.
  if (t.gasto >= 500 && (t.conv === 0 || t.valor / t.gasto < 0.8)) {
    const r = t.valor / t.gasto;
    return { tipo: 'reduzir', titulo: 'REDUZIR / REVISAR', resumo: `${brlTxt(t.gasto)} gastos em 3 dias com ${Math.round(t.conv)} conversões · ROAS ${roasTxt(r)}`,
      acao: 'Não escale. Está gastando sem retorno: revise criativo, página e campanhas — e confira se as vendas estão chegando ao Google (TAG).',
      motivos: [`Gasto de 3 dias: ${brlTxt(t.gasto)}, com ${Math.round(t.conv)} conversões e ROAS ${roasTxt(r)} (ruim abaixo de 0,80x)`, ...nota] };
  }
  if (t.gasto < 150 || t.conv < 8) {
    return { tipo: 'sem_dado', titulo: 'SEM DADO', resumo: `Só ${brlTxt(t.gasto)} gastos e ${Math.round(t.conv)} conversões nos últimos 3 dias.`,
      acao: 'Poucos dados para decidir escala. Espere juntar pelo menos R$ 150 de gasto e 8 conversões nos últimos 3 dias.', motivos: nota };
  }
  const roas = t.valor / t.gasto, cpa = t.gasto / t.conv;
  const bons = ult3.filter((d) => d.status === 'bom').length, ruins = ult3.filter((d) => d.status === 'ruim').length, medios = ult3.filter((d) => d.status === 'medio').length;
  const resumo = `ROAS ${roasTxt(roas)} nos últimos 3 dias · CPA ${brlTxt(cpa)}${metaCpa ? ` (meta ${brlTxt(metaCpa)})` : ''} · ${bons} bom, ${medios} médio, ${ruins} ruim`;
  const motivos = [`ROAS de 3 dias: ${roasTxt(roas)} (bom a partir de 1,20x; ruim abaixo de 0,80x)`, ...(metaCpa ? [`CPA de 3 dias: ${brlTxt(cpa)} contra meta de ${brlTxt(metaCpa)}`] : []), `Dias: ${bons} bom, ${medios} médio, ${ruins} ruim`, ...nota];
  if (roas < 0.8 || ruins >= 2 || (metaCpa && cpa > metaCpa * 1.3)) {
    return { tipo: 'reduzir', titulo: 'REDUZIR / REVISAR', resumo, acao: 'Não escale. Revise criativo, página e campanhas antes de gastar mais; reduza nas janelas fracas.', motivos };
  }
  if (roas >= 1.2 && ruins === 0 && bons >= 2 && (!metaCpa || cpa <= metaCpa * 1.05)) {
    return { tipo: 'escalar', titulo: 'ESCALAR', resumo, acao: 'Pode subir o orçamento uns 20% (um passo de cada vez), de preferência antes da janela quente.', motivos };
  }
  return { tipo: 'manter', titulo: 'MANTER', resumo, acao: 'Segure o orçamento e observe mais 1–2 dias antes de mexer.', motivos };
}

export type EscalaProduto = {
  produto: string; label: string; mercado: string; tz: string; flag: string;
  veredito: Veredito; dias: DiaEscala[]; semana: SemanaEscala[];
  gasto: number; conv: number; valor: number; cpa: number | null; roas: number | null; metaCpa: number | null; confianca: Confianca;
  vendasReais: number; blocos: Bloco[]; quentes: number[]; frias: number[];
  orcamento: { bateHora: number | null; diasBateu: number; diasTotal: number; orcamentoDia: number };
  sugestoes: string[];
  /** Só quando se pede UM produto: conversões e gasto por dia da semana (0 = domingo) × janela de 3 h, na hora local do mercado. */
  matriz?: { dow: number; blocos: { conv: number; gasto: number }[] }[];
};
export type EscalaResposta = {
  dias: number; produtos: EscalaProduto[]; semDados: boolean; ultimaHora: string | null; nota: string;
  periodo: { desde: string; ate: string; dow: number[] | null }; dadosDesde: string | null;
};

const DATA = /^\d{4}-\d{2}-\d{2}$/;
const DOW: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
const dowFmts = new Map<string, Intl.DateTimeFormat>();
/** Dia da semana (0 = domingo) de um instante UTC, na data LOCAL do mercado. */
function diaDaSemana(utcMs: number, tz: string): number {
  let f = dowFmts.get(tz);
  if (!f) { f = new Intl.DateTimeFormat('en-US', { timeZone: tz, weekday: 'short' }); dowFmts.set(tz, f); }
  return DOW[f.format(new Date(utcMs))] ?? 0;
}

const fmts = new Map<string, Intl.DateTimeFormat>();
/** Hora (0–23) de um instante UTC num fuso. */
export function horaLocal(utcMs: number, tz: string): number {
  let f = fmts.get(tz);
  if (!f) { f = new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', hourCycle: 'h23' }); fmts.set(tz, f); }
  return Number(f.format(new Date(utcMs))) % 24;
}
/** (data, hora) da conta (Brasília, UTC-3) → instante UTC. */
const brtParaUtc = (data: string, hora: number) => Date.UTC(Number(data.slice(0, 4)), Number(data.slice(5, 7)) - 1, Number(data.slice(8, 10)), hora + 3);
const janela = (ini: number) => `${String(ini).padStart(2, '0')}h–${String((ini + BLOCO_H) % 24).padStart(2, '0')}h`;
const brl = (v: number) => 'R$ ' + Math.round(v).toLocaleString('pt-BR');

async function mercados(): Promise<Record<string, Mercado>> {
  const out = { ...MERCADOS_PADRAO };
  try {
    const r = await d1Query("SELECT value FROM kv_config WHERE key = 'HORARIO_MERCADOS'");
    const extra = JSON.parse(String(r[0]?.value || '{}'));
    for (const [p, v] of Object.entries<any>(extra)) out[p] = { mercado: String(v.mercado || 'Brasil'), tz: String(v.tz || 'America/Sao_Paulo'), flag: String(v.bandeira || '🌐') };
  } catch { /* sem override */ }
  return out;
}

/**
 * Período: from/to (datas de Brasília) ou `dias` (até hoje). `dow` filtra dias da semana na data LOCAL do mercado (0 = domingo … 6 = sábado):
 * dias úteis = [1,2,3,4,5], fim de semana = [0,6].
 */
export async function analisarEscala(opts: { produto?: string | null; dias?: number; desde?: string | null; ate?: string | null; dow?: number[] | null } = {}): Promise<EscalaResposta> {
  const hoje = new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 10);
  const soDias = (d: string, n: number) => new Date(Date.parse(d + 'T00:00:00Z') + n * 86400_000).toISOString().slice(0, 10);
  let ate = opts.ate && DATA.test(opts.ate) ? opts.ate : hoje;
  if (ate > hoje) ate = hoje;
  let desde = opts.desde && DATA.test(opts.desde) ? opts.desde : soDias(ate, -((opts.dias && opts.dias > 0 ? Math.min(120, opts.dias) : DIAS_PADRAO) - 1));
  if (desde > ate) desde = ate;
  if (Date.parse(ate) - Date.parse(desde) > 120 * 86400_000) desde = soDias(ate, -120);
  const dias = Math.round((Date.parse(ate) - Date.parse(desde)) / 86400_000) + 1;
  const dow = opts.dow && opts.dow.length && opts.dow.length < 7 ? new Set(opts.dow) : null;
  const periodo = { desde, ate, dow: dow ? [...dow].sort() : null };

  let horas: any[] = [];
  let dadosDesde: string | null = null;
  try {
    horas = await d1Query('SELECT customer_id, campaign_id, date, hour, cost, clicks, conversions, conv_value FROM upfiy_campaign_hourly WHERE date >= ? AND date <= ?', [desde, ate]);
    dadosDesde = String((await d1Query('SELECT MIN(date) AS d FROM upfiy_campaign_hourly'))[0]?.d || '') || null;
  } catch { /* a tabela nasce na 1ª rodada do monitor */ }
  if (!horas.length) return { dias, produtos: [], semDados: true, ultimaHora: null, periodo, dadosDesde, nota: dadosDesde ? `Sem dados por hora entre ${desde} e ${ate}. O histórico guardado começa em ${dadosDesde}.` : 'O monitor da VPS ainda não guardou dados por hora. Na próxima rodada ele traz 45 dias de histórico.' };

  const [{ produtoDe }, contas, prods, mer, metaRows, budgetRows] = await Promise.all([
    criarResolvedorDeProduto(), listConnectedAccounts(), listarProdutos(true), mercados(),
    d1Query('SELECT name, cpa_target FROM upfiy_products WHERE cpa_target IS NOT NULL'),
    d1Query("SELECT customer_id, campaign_id, budget FROM upfiy_campaign_meta WHERE status = 'ENABLED'"),
  ]);
  void contas;
  const label = new Map(prods.map((p) => [p.name, p.label || p.name]));
  const meta = new Map(metaRows.map((r) => [String(r.name), Number(r.cpa_target)]));
  const orcCamp = new Map(budgetRows.map((r) => [`${r.customer_id}:${r.campaign_id}`, Number(r.budget) || 0]));

  type Acc = { blocos: { gasto: number; conv: number; valor: number; cliques: number; vendas: number }[]; gasto: number; conv: number; valor: number; vendas: number; mat: { conv: number; gasto: number; valor: number }[][]; dia: Map<string, Tot> };
  const por = new Map<string, Acc>();
  const novo = (): Acc => ({ blocos: Array.from({ length: 24 / BLOCO_H }, () => ({ gasto: 0, conv: 0, valor: 0, cliques: 0, vendas: 0 })), gasto: 0, conv: 0, valor: 0, vendas: 0, mat: Array.from({ length: 7 }, () => Array.from({ length: 24 / BLOCO_H }, () => ({ conv: 0, gasto: 0, valor: 0 }))), dia: new Map() });
  const diaCamp = new Map<string, { prod: string; camp: string; dia: string; horas: [number, number][] }>();
  let ultima: string | null = null;

  for (const r of horas) {
    const prod = produtoDe(String(r.customer_id), String(r.campaign_id));
    if (!prod || (opts.produto && prod !== opts.produto)) continue;
    const m = mer[prod] || MERCADO_BRASIL;
    const utc = brtParaUtc(String(r.date), Number(r.hour));
    const dw = diaDaSemana(utc, m.tz);
    if (dow && !dow.has(dw)) continue;
    const b = horaLocal(utc, m.tz);
    const a = por.get(prod) || novo(); por.set(prod, a);
    const cell = a.blocos[Math.floor(b / BLOCO_H)];
    const gasto = Number(r.cost) || 0, conv = Number(r.conversions) || 0, valor = Number(r.conv_value) || 0;
    cell.gasto += gasto; cell.conv += conv; cell.valor += valor; cell.cliques += Number(r.clicks) || 0;
    a.gasto += gasto; a.conv += conv; a.valor += valor;
    const mc = a.mat[dw][Math.floor(b / BLOCO_H)]; mc.conv += conv; mc.gasto += gasto; mc.valor += valor;
    const dd = a.dia.get(String(r.date)) || { gasto: 0, conv: 0, valor: 0 }; dd.gasto += gasto; dd.conv += conv; dd.valor += valor; a.dia.set(String(r.date), dd);
    const k = `${prod}|${r.customer_id}:${r.campaign_id}|${r.date}`;
    const dc = diaCamp.get(k) || { prod, camp: `${r.customer_id}:${r.campaign_id}`, dia: String(r.date), horas: [] };
    dc.horas.push([Number(r.hour), gasto]); diaCamp.set(k, dc);
    const stamp = `${r.date} ${String(r.hour).padStart(2, '0')}h`;
    if (!ultima || stamp > ultima) ultima = stamp;
  }

  // Vendas reais pela hora da compra (na hora local do mercado): a outra ponta do mesmo funil.
  try {
    const { desdeUtc, ateUtc } = limitesBrt(desde, hoje);
    for (const v of await carregarVendas(desdeUtc, ateUtc, { produto: opts.produto || null })) {
      if (!v.produto || !por.has(v.produto)) continue;
      const m = mer[v.produto] || MERCADO_BRASIL;
      const a = por.get(v.produto)!;
      const quando = Date.parse(v.at.replace(' ', 'T') + 'Z');
      if (dow && !dow.has(diaDaSemana(quando, m.tz))) continue;
      a.blocos[Math.floor(horaLocal(quando, m.tz) / BLOCO_H)].vendas += 1;
      a.vendas += 1;
    }
  } catch { /* sem vendas: o resto continua */ }

  const produtos: EscalaProduto[] = [];
  for (const [prod, a] of por) {
    const m = mer[prod] || MERCADO_BRASIL;
    const cpaMedio = a.conv > 0 ? a.gasto / a.conv : null;
    const conf = confianca(a.conv);
    const blocos: Bloco[] = a.blocos.map((c, i) => {
      const cpa = c.conv > 0 ? c.gasto / c.conv : null;
      let status: Bloco['status'] = 'normal';
      if (confianca(c.conv) === 'insuficiente' && !(cpaMedio && c.gasto >= Math.max(cpaMedio * 2, 80) && c.conv === 0)) status = 'sem_amostra';
      if (cpaMedio && c.conv >= 8 && cpa != null && cpa <= cpaMedio * 0.85) status = 'quente';
      else if (cpaMedio && c.gasto >= Math.max(cpaMedio * 2, 80) && (c.conv === 0 || (cpa != null && cpa >= cpaMedio * 1.4))) status = 'fria';
      return {
        ini: i * BLOCO_H, fim: (i + 1) * BLOCO_H, gasto: c.gasto, conv: c.conv, valor: c.valor, cliques: c.cliques, cpa, roas: c.gasto > 0 ? c.valor / c.gasto : null,
        confianca: confianca(c.conv), partGasto: a.gasto ? c.gasto / a.gasto : 0, partConv: a.conv ? c.conv / a.conv : 0, vendasReais: c.vendas, status,
      };
    });
    const quentes = blocos.map((b, i) => (b.status === 'quente' ? i : -1)).filter((i) => i >= 0);
    const frias = blocos.map((b, i) => (b.status === 'fria' ? i : -1)).filter((i) => i >= 0);

    // Ritmo do orçamento: hora local em que o gasto do dia chega a 95% do orçamento da campanha (dias fechados, sem hoje).
    const bateu: number[] = []; let diasTotal = 0; let orcDia = 0;
    const camps = new Set<string>();
    for (const dc of diaCamp.values()) {
      if (dc.prod !== prod || dc.dia === hoje) continue;
      const orc = orcCamp.get(dc.camp) || 0;
      if (orc <= 0) continue;
      camps.add(dc.camp); diasTotal++;
      let acum = 0;
      for (const [h, c] of dc.horas.sort((x, y) => x[0] - y[0])) { acum += c; if (acum >= orc * 0.95) { bateu.push(horaLocal(brtParaUtc(dc.dia, h), m.tz)); break; } }
    }
    for (const c of camps) orcDia += orcCamp.get(c) || 0;
    bateu.sort((x, y) => x - y);
    const bateHora = bateu.length ? bateu[Math.floor(bateu.length / 2)] : null;

    const sugestoes: string[] = [];
    const bom = conf === 'média' || conf === 'alta';
    if (!bom) sugestoes.push(`Ainda sem amostra para cravar horário: ${Math.round(a.conv)} conversões em ${dias} dias (preciso de pelo menos 15). Sem recomendação por enquanto.`);
    else {
      if (quentes.length) sugestoes.push(`Janela quente (hora ${m.mercado}): ${quentes.map((i) => janela(blocos[i].ini)).join(', ')} — CPA pelo menos 15% melhor que o do produto (${blocos[quentes[0]].cpa ? brl(blocos[quentes[0]].cpa as number) : '—'} contra ${cpaMedio ? brl(cpaMedio) : '—'}). É onde vale concentrar orçamento.`);
      if (frias.length) sugestoes.push(`Janela fraca: ${frias.map((i) => janela(blocos[i].ini)).join(', ')} — gasta sem retorno. Considere reduzir lance ou orçamento nesse horário, depois de confirmar com mais dias.`);
      if (bateHora != null && diasTotal && bateu.length / diasTotal >= 0.5) {
        const depois = quentes.filter((i) => blocos[i].ini > bateHora);
        sugestoes.push(`O orçamento (${brl(orcDia)}/dia) costuma acabar por volta das ${String(bateHora).padStart(2, '0')}h local (${bateu.length} de ${diasTotal} dias).` + (depois.length ? ` A janela quente ainda vem depois (${janela(blocos[depois[0]].ini)}): suba o orçamento ou redistribua.` : ''));
      }
      if (!quentes.length && !frias.length) sugestoes.push('Sem janela que se destaque com a amostra atual: o desempenho está parecido ao longo do dia.');
    }
    // Dia a dia (data de Brasília, a do Google) e dias da semana (data local do mercado): cada um recebe bom / médio / ruim.
    const metaCpa = meta.get(prod) ?? null;
    const diasArr: DiaEscala[] = [];
    for (let t = Date.parse(desde + 'T00:00:00Z'); t <= Date.parse(ate + 'T00:00:00Z'); t += 86400_000) {
      const data = new Date(t).toISOString().slice(0, 10);
      const tot = a.dia.get(data) || { gasto: 0, conv: 0, valor: 0 };
      diasArr.push({ ...tot, data, dow: new Date(t).getUTCDay(), cpa: tot.conv > 0 ? tot.gasto / tot.conv : null, roas: tot.gasto > 0 ? tot.valor / tot.gasto : null, status: classificarDia(tot, metaCpa), parcial: data === hoje });
    }
    const semana: SemanaEscala[] = [1, 2, 3, 4, 5, 6, 0].map((d) => {
      const tot = a.mat[d].reduce((s, c) => ({ gasto: s.gasto + c.gasto, conv: s.conv + c.conv, valor: s.valor + c.valor }), { gasto: 0, conv: 0, valor: 0 });
      return { ...tot, dow: d, cpa: tot.conv > 0 ? tot.gasto / tot.conv : null, roas: tot.gasto > 0 ? tot.valor / tot.gasto : null, status: classificarDia(tot, metaCpa, 60) };
    });
    produtos.push({
      veredito: montarVeredito(diasArr, metaCpa), dias: diasArr.slice(-45), semana,
      produto: prod, label: label.get(prod) || prod, mercado: m.mercado, tz: m.tz, flag: m.flag,
      gasto: a.gasto, conv: a.conv, valor: a.valor, cpa: cpaMedio, roas: a.gasto > 0 ? a.valor / a.gasto : null, metaCpa: meta.get(prod) ?? null, confianca: conf,
      vendasReais: a.vendas, blocos, quentes, frias, orcamento: { bateHora, diasBateu: bateu.length, diasTotal, orcamentoDia: orcDia }, sugestoes,
      ...(opts.produto ? { matriz: [1, 2, 3, 4, 5, 6, 0].map((d) => ({ dow: d, blocos: a.mat[d] })) } : {}),
    });
  }
  produtos.sort((x, y) => y.gasto - x.gasto);
  return {
    dias, produtos, semDados: false, ultimaHora: ultima, periodo, dadosDesde,
    nota: 'Conversão do Google entra na hora do clique que gerou a venda. Janelas de 3 h na hora local do mercado; só vira recomendação com amostra suficiente.',
  };
}
