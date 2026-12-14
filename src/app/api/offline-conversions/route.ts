import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/supabase';
import { d1Query } from '@/lib/d1';
import { acharProduto, lerProduto, filtroProdutoSQL } from '@/lib/produtos';

/**
 * Conversões enviadas ao Google Ads — quem envia é o Worker de rastreamento
 * (https://track.seudominio.com), que registra cada tentativa em `conversions_log`.
 * Aqui só lemos esse log + contamos as vendas aprovadas sem gclid/gbraid/wbraid
 * (essas nunca podem ser enviadas ao Google Ads).
 *
 * Filtros (query string): `from` e `to` (YYYY-MM-DD, horário de Brasília) ou `days` (padrão 30).
 */

const STATUS_LABEL: Record<string, string> = {
  sent: 'Enviada',
  error: 'Erro',
  skipped: 'Ignorada',
  pending: 'Pendente',
};

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function sqliteUtcToIso(v: string | null | undefined): string | null {
  if (!v) return null;
  const s = String(v).trim().replace(' ', 'T');
  const d = new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(s) ? s : `${s}Z`);
  return isNaN(d.getTime()) ? null : d.toISOString();
}

/** Monta o filtro de período sobre `created_at` (UTC) usando a data local (UTC-3). */
function periodFilter(sp: URLSearchParams, col: string): { sql: string; params: any[]; from: string | null; to: string | null; days: number | null } {
  const from = sp.get('from');
  const to = sp.get('to');
  if (from && DATE_RE.test(from)) {
    const end = to && DATE_RE.test(to) ? to : from;
    return {
      sql: `date(datetime(${col}, '-3 hours')) BETWEEN ? AND ?`,
      params: [from, end],
      from, to: end, days: null,
    };
  }
  const days = Math.min(Math.max(parseInt(sp.get('days') ?? '30', 10) || 30, 1), 365);
  return {
    sql: `date(datetime(${col}, '-3 hours')) >= date('now', '-3 hours', ?)`,
    params: [`-${days - 1} days`],
    from: null, to: null, days,
  };
}

export async function GET(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const sp = new URL(request.url).searchParams;
  const logPeriod = periodFilter(sp, 'c.created_at');
  const purPeriod = periodFilter(sp, 'created_at');
  // Por produto: só as conversões cujas vendas são dele.
  const produto = await acharProduto(lerProduto(sp));
  const fLog = produto ? { sql: ` AND c.transaction_id IN (SELECT transaction_id FROM purchases WHERE product_name = ?)`, params: [produto.name] } : { sql: '', params: [] as string[] };
  const fPur = filtroProdutoSQL(produto?.name ?? null);

  try {
    const [logRows, statusRows, notSendableRows] = await Promise.all([
      d1Query(
        `SELECT c.id, c.event_name, c.event_id, c.transaction_id, c.value, c.currency,
                c.status, c.detail, c.created_at,
                (SELECT p.utm_source    FROM purchases p WHERE p.transaction_id = c.transaction_id AND p.event_name = 'purchase' LIMIT 1) AS utm_source,
                (SELECT p.utm_campaign  FROM purchases p WHERE p.transaction_id = c.transaction_id AND p.event_name = 'purchase' LIMIT 1) AS utm_campaign,
                (SELECT p.product_name  FROM purchases p WHERE p.transaction_id = c.transaction_id AND p.event_name = 'purchase' LIMIT 1) AS product_name,
                (SELECT p.customer_email FROM purchases p WHERE p.transaction_id = c.transaction_id AND p.event_name = 'purchase' LIMIT 1) AS customer_email,
                (SELECT p.platform      FROM purchases p WHERE p.transaction_id = c.transaction_id AND p.event_name = 'purchase' LIMIT 1) AS platform
           FROM conversions_log c
          WHERE c.destination = 'google_ads' AND ${logPeriod.sql}${fLog.sql}
          ORDER BY c.created_at DESC
          LIMIT 500`,
        [...logPeriod.params, ...fLog.params]
      ),
      d1Query(
        `SELECT c.status, COUNT(*) AS n, COALESCE(SUM(c.value), 0) AS total
           FROM conversions_log c
          WHERE c.destination = 'google_ads' AND ${logPeriod.sql}${fLog.sql}
          GROUP BY c.status`,
        [...logPeriod.params, ...fLog.params]
      ),
      d1Query(
        `SELECT COUNT(*) AS n, COALESCE(SUM(value), 0) AS total
           FROM purchases
          WHERE event_name = 'purchase'
            AND COALESCE(gclid, '') = '' AND COALESCE(gbraid, '') = '' AND COALESCE(wbraid, '') = ''
            AND ${purPeriod.sql}${fPur.sql}`,
        [...purPeriod.params, ...fPur.params]
      ),
    ]);

    const conversions = logRows.map((r) => {
      const status = String(r.status ?? '');
      const label = STATUS_LABEL[status] ?? status;
      const detail = r.detail ? String(r.detail) : '';
      return {
        // campos que a página já usa
        id:              String(r.id),
        transaction_id:  r.transaction_id ?? '',
        amount:          Number(r.value) || 0,
        utm_source:      r.utm_source || 'google_ads',
        utm_campaign:    r.utm_campaign ?? undefined,
        customer_name:   r.customer_email ?? undefined,
        notes:           detail ? `${label}: ${detail}` : label,
        conversion_date: sqliteUtcToIso(r.created_at) ?? r.created_at,
        // extras do log do Worker
        status,
        status_label:    label,
        detail:          detail || null,
        event_name:      r.event_name ?? null,
        event_id:        r.event_id ?? null,
        currency:        r.currency ?? 'BRL',
        product_name:    r.product_name ?? null,
        platform:        r.platform ?? null,
      };
    });

    const by_status: Record<string, { count: number; value: number }> = {};
    for (const r of statusRows) {
      by_status[String(r.status ?? '')] = { count: Number(r.n) || 0, value: Number(r.total) || 0 };
    }

    return NextResponse.json({
      conversions,
      total: conversions.length,
      summary: {
        by_status,
        sent:    by_status.sent?.count ?? 0,
        errors:  by_status.error?.count ?? 0,
        skipped: by_status.skipped?.count ?? 0,
        pending: by_status.pending?.count ?? 0,
        // vendas aprovadas no período sem gclid/gbraid/wbraid — nunca podem ir pro Google Ads
        not_sendable:       Number(notSendableRows[0]?.n) || 0,
        not_sendable_value: Number(notSendableRows[0]?.total) || 0,
      },
      period: { from: logPeriod.from, to: logPeriod.to, days: logPeriod.days },
      message: 'As conversões são enviadas automaticamente ao Google Ads pelo Worker de rastreamento.',
    });
  } catch (err: any) {
    return NextResponse.json(
      { conversions: [], total: 0, error: `Erro ao consultar o banco: ${err.message}` },
      { status: 500 }
    );
  }
}

// POST — upload manual desativado: o Worker envia as conversões automaticamente
export async function POST(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  return NextResponse.json(
    {
      success: false,
      error:
        'O envio manual foi desativado. As conversões são enviadas automaticamente ao Google Ads pelo Worker de ' +
        'rastreamento (https://track.seudominio.com) quando a venda chega pelo webhook com gclid/gbraid/wbraid.',
    },
    { status: 410 }
  );
}
