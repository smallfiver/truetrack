import { d1Query } from '@/lib/d1';

// Checkouts iniciados por dia (Brasília), pela FAIXA DE ID (o mesmo truque de /api/live): o filtro datetime(created_at, '-3 hours')
// sozinho não usa índice de data e lia os ~150 mil "initiate_checkout" do banco inteiro mesmo para "hoje" (0,6–0,7 s de SQL, travando
// as outras consultas). Aqui o primeiro id do período sai do índice de created_at e a contagem só anda nos ids dali pra frente.
// A faixa de id leva 1 hora de folga de cada lado e o filtro de data ORIGINAL continua valendo: o resultado é o mesmo.
// n = checkouts iniciados; visitas = entradas na página ("Vis. Página" do funil da UTMify) — mesma varredura, sem custo extra.
// Usado pelo Resumo (/api/dashboard/metrics) e pelo Relatório diário (/api/dashboard/relatorio-diario).
const ICS_DIA_SQL = `
  SELECT substr(datetime(created_at, '-3 hours'), 1, 10) AS dia,
         SUM(CASE WHEN event_name = 'initiate_checkout' THEN 1 ELSE 0 END) AS n,
         SUM(CASE WHEN event_name = 'landing' THEN 1 ELSE 0 END) AS visitas FROM events
  WHERE id >= (SELECT id FROM events WHERE created_at >= ? ORDER BY created_at LIMIT 1)
    AND id < COALESCE((SELECT id FROM events WHERE created_at >= ? ORDER BY created_at LIMIT 1), 9223372036854775807)
    AND event_name IN ('initiate_checkout', 'landing')
    AND datetime(created_at, '-3 hours') >= ? AND datetime(created_at, '-3 hours') <= ? __P__ GROUP BY dia`;
const FOLGA_ID_MS = 3600_000;
const utcDe = (t: number) => new Date(t).toISOString().slice(0, 19).replace('T', ' ');
const msDe = (utc: string) => Date.parse(utc.replace(' ', 'T') + 'Z');

/** desdeUtc/ateUtc: limites UTC do período (limitesBrt); startDate/endDate: dias em Brasília (yyyy-MM-dd). */
export function icsPorDia(desdeUtc: string, ateUtc: string, startDate: string, endDate: string, produto: string | null) {
  return d1Query(ICS_DIA_SQL.replace('__P__', produto ? 'AND product_name = ?' : ''), [
    utcDe(msDe(desdeUtc) - FOLGA_ID_MS), utcDe(msDe(ateUtc) + FOLGA_ID_MS),
    `${startDate} 00:00:00`, `${endDate} 23:59:59`, ...(produto ? [produto] : []),
  ]);
}
