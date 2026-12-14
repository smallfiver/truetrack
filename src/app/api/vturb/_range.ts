import { subDays, format, parseISO } from 'date-fns';

export function periodFromRange(range: string | null) {
  const r = range ?? '7d';
  const days = r === 'today' || r === 'yesterday' ? 1 : r === '14d' ? 14 : r === '30d' ? 30 : 7;
  // Datas no fuso de Brasília (o servidor roda em UTC).
  const nowBrt = new Date(Date.now() - 3 * 3600_000);
  const today = nowBrt.toISOString().slice(0, 10);
  const endDate = r === 'yesterday' ? format(subDays(parseISO(today), 1), 'yyyy-MM-dd') : today;
  const startDate = format(subDays(parseISO(endDate), days - 1), 'yyyy-MM-dd');
  return { startDate, endDate, days };
}
