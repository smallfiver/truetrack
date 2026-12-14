import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/supabase';
import { d1Query } from '@/lib/d1';
import { lerPeriodo } from '@/lib/periodo';

// Padrões de bloqueio: ocorrências gravadas pelo monitor da VPS em
// ads_policy_events (anúncios reprovados pela API do Google Ads + suspensões,
// com o motivo lido do e-mail pelo Contestador e o que mudou nas 48h antes).
export async function GET(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const { days, desdeUtc, ateUtc } = lerPeriodo(new URL(request.url).searchParams, 30);

  try {
    const [events, byTopic, byDomain, byProduct, byAccount, reasons, totals] = await Promise.all([
      d1Query(
        `SELECT * FROM ads_policy_events WHERE first_seen BETWEEN ? AND ? ORDER BY first_seen DESC LIMIT 200`,
        [desdeUtc, ateUtc]
      ),
      d1Query(
        `SELECT policy_topic, policy_label, COUNT(*) AS n, COUNT(DISTINCT customer_id) AS contas,
                SUM(CASE WHEN resolved_at IS NULL THEN 1 ELSE 0 END) AS abertos
         FROM ads_policy_events WHERE kind LIKE 'ad_%' AND first_seen BETWEEN ? AND ?
         GROUP BY policy_topic ORDER BY n DESC`,
        [desdeUtc, ateUtc]
      ),
      d1Query(
        `SELECT domain, COUNT(*) AS n, COUNT(DISTINCT customer_id) AS contas, GROUP_CONCAT(DISTINCT policy_label) AS motivos
         FROM ads_policy_events WHERE kind LIKE 'ad_%' AND domain IS NOT NULL AND domain != '' AND first_seen BETWEEN ? AND ?
         GROUP BY domain ORDER BY n DESC LIMIT 15`,
        [desdeUtc, ateUtc]
      ),
      d1Query(
        `SELECT COALESCE(product_name, '(sem produto ligado)') AS product, COUNT(*) AS n, COUNT(DISTINCT customer_id) AS contas
         FROM ads_policy_events WHERE first_seen BETWEEN ? AND ? GROUP BY product ORDER BY n DESC LIMIT 15`,
        [desdeUtc, ateUtc]
      ),
      d1Query(
        `SELECT customer_id, account_label,
                SUM(CASE WHEN kind LIKE 'ad_%' AND severity = 'high' THEN 1 ELSE 0 END) AS reprovados,
                SUM(CASE WHEN kind = 'account_suspended' THEN 1 ELSE 0 END) AS suspensoes,
                SUM(CASE WHEN resolved_at IS NULL AND kind = 'account_suspended' THEN 1 ELSE 0 END) AS suspensa_agora
         FROM ads_policy_events WHERE first_seen BETWEEN ? AND ?
         GROUP BY customer_id ORDER BY suspensoes DESC, reprovados DESC`,
        [desdeUtc, ateUtc]
      ),
      d1Query(
        `SELECT COALESCE(suspension_reason, 'Motivo não identificado (e-mail não lido)') AS reason, COUNT(*) AS n
         FROM ads_policy_events WHERE kind = 'account_suspended' AND first_seen BETWEEN ? AND ?
         GROUP BY reason ORDER BY n DESC`,
        [desdeUtc, ateUtc]
      ),
      d1Query(
        `SELECT
           SUM(CASE WHEN kind LIKE 'ad_%' AND severity = 'high' AND resolved_at IS NULL THEN 1 ELSE 0 END) AS reprovados_abertos,
           SUM(CASE WHEN kind LIKE 'ad_%' AND severity = 'high' THEN 1 ELSE 0 END) AS reprovados_total,
           SUM(CASE WHEN kind = 'account_suspended' AND resolved_at IS NULL THEN 1 ELSE 0 END) AS suspensas_agora,
           SUM(CASE WHEN kind = 'account_suspended' THEN 1 ELSE 0 END) AS suspensoes_total,
           SUM(CASE WHEN resolved_at IS NOT NULL THEN 1 ELSE 0 END) AS resolvidos
         FROM ads_policy_events WHERE first_seen BETWEEN ? AND ?`,
        [desdeUtc, ateUtc]
      ),
    ]);

    // O que costuma ser alterado antes de uma suspensão
    const changeCount: Record<string, number> = {};
    for (const e of events) {
      if (e.kind !== 'account_suspended' || !e.changes_before) continue;
      try {
        for (const c of JSON.parse(e.changes_before) as string[]) {
          const what = c.replace(/^\d{2}\/\d{2} \d{2}:\d{2}\s+/, '').replace(/\s*\(.*\)$/, '');
          changeCount[what] = (changeCount[what] || 0) + 1;
        }
      } catch {
        // ignora JSON inválido
      }
    }
    const changesBefore = Object.entries(changeCount)
      .map(([change, n]) => ({ change, n }))
      .sort((a, b) => b.n - a.n)
      .slice(0, 10);

    const iso = (v: any) => (v ? `${String(v).replace(' ', 'T')}Z` : null);
    return NextResponse.json({
      days,
      totals: Object.fromEntries(Object.entries(totals[0] || {}).map(([k, v]) => [k, Number(v) || 0])),
      by_topic: byTopic.map((r) => ({ ...r, n: Number(r.n), contas: Number(r.contas), abertos: Number(r.abertos) })),
      by_domain: byDomain.map((r) => ({ ...r, n: Number(r.n), contas: Number(r.contas) })),
      by_product: byProduct.map((r) => ({ ...r, n: Number(r.n), contas: Number(r.contas) })),
      by_account: byAccount.map((r) => ({
        ...r,
        reprovados: Number(r.reprovados),
        suspensoes: Number(r.suspensoes),
        suspensa_agora: Number(r.suspensa_agora) > 0,
      })),
      suspension_reasons: reasons.map((r) => ({ reason: r.reason, n: Number(r.n) })),
      changes_before_suspension: changesBefore,
      events: events.map((e) => ({
        ...e,
        first_seen: iso(e.first_seen),
        last_seen: iso(e.last_seen),
        resolved_at: iso(e.resolved_at),
        changes_before: (() => {
          try {
            return e.changes_before ? JSON.parse(e.changes_before) : [];
          } catch {
            return [];
          }
        })(),
      })),
    });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
