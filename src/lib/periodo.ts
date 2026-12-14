import { subDays, format, parseISO, differenceInCalendarDays } from 'date-fns';

/**
 * Período de qualquer relatório do painel, lido da URL — num lugar só.
 *
 * Cada API tinha a sua leitura (umas só `range=7d`, outras só `days=30`), e
 * nenhuma aceitava uma data escolhida. Aqui valem os três jeitos:
 *
 *   ?from=2026-09-01&to=2026-09-10   intervalo escolhido no calendário
 *   ?days=30                          atalho em dias
 *   ?range=7d | today | yesterday     formato antigo (continua funcionando)
 *
 * As datas saem no fuso de Brasília: o servidor roda em UTC, e sem isso a
 * venda das 22h cairia "no dia seguinte".
 */

const DATA = /^\d{4}-\d{2}-\d{2}$/;
const MAX_DIAS = 366;

export type PeriodoApi = {
  startDate: string;          // 2026-09-01
  endDate: string;            // 2026-09-10
  days: number;
  /** Limites prontos para `created_at BETWEEN ? AND ?` (created_at está em UTC). */
  desdeUtc: string;
  ateUtc: string;
  personalizado: boolean;
};

function hojeBrt() {
  return new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 10);
}

/** 00:00 de Brasília = 03:00 UTC do mesmo dia; 23:59:59 de Brasília = 02:59:59 UTC do dia seguinte. */
function limitesUtc(startDate: string, endDate: string) {
  const desde = `${startDate} 03:00:00`;
  const ate = `${format(subDays(parseISO(endDate), -1), 'yyyy-MM-dd')} 02:59:59`;
  return { desdeUtc: desde, ateUtc: ate };
}

export function lerPeriodo(sp: URLSearchParams, padraoDias = 30): PeriodoApi {
  const from = sp.get('from');
  const to = sp.get('to');
  const hoje = hojeBrt();

  // 1) intervalo escolhido
  if (from && to && DATA.test(from) && DATA.test(to)) {
    let [ini, fim] = from <= to ? [from, to] : [to, from];
    if (fim > hoje) fim = hoje;
    if (ini > fim) ini = fim;
    let days = differenceInCalendarDays(parseISO(fim), parseISO(ini)) + 1;
    if (days > MAX_DIAS) {
      days = MAX_DIAS;
      ini = format(subDays(parseISO(fim), MAX_DIAS - 1), 'yyyy-MM-dd');
    }
    return { startDate: ini, endDate: fim, days, ...limitesUtc(ini, fim), personalizado: true };
  }

  // 2) atalho em dias, ou 3) o formato antigo "range"
  const range = sp.get('range');
  const daysParam = Number(sp.get('days'));
  let days = padraoDias;
  let endDate = hoje;
  if (daysParam > 0) {
    days = Math.min(MAX_DIAS, Math.floor(daysParam));
  } else if (range) {
    if (range === 'today') days = 1;
    else if (range === 'yesterday') { days = 1; endDate = format(subDays(parseISO(hoje), 1), 'yyyy-MM-dd'); }
    else {
      const n = parseInt(range, 10);              // '7d' | '14d' | '30d' | '90d'
      if (n > 0) days = Math.min(MAX_DIAS, n);
    }
  }
  const startDate = format(subDays(parseISO(endDate), days - 1), 'yyyy-MM-dd');
  return { startDate, endDate, days, ...limitesUtc(startDate, endDate), personalizado: false };
}
