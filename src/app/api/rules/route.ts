import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/supabase';
import { d1Query, type D1Row } from '@/lib/d1';

// Regras de automação — tabela `upfiy_rules` no D1 (negócio único, sem user_id).
//
// A tabela é "plana" (metric/operator/threshold/period/action/action_value),
// mas a UI (src/app/dashboard/rules) trabalha com o formato antigo aninhado
// (condition: {metric, operator, value, period}, action: {type, params}).
// Este arquivo converte nos dois sentidos para a UI continuar igual.
//
// O motor que executa roda no monitor da VPS (vps-ads-monitor/monitor.py, run_rules).

function errorMessage(err: unknown) {
  return err instanceof Error ? err.message : String(err);
}

function toRule(row: D1Row) {
  const active = Number(row.active ?? 1) === 1;
  const threshold = Number(row.threshold ?? 0);
  const actionValue = row.action_value === null || row.action_value === undefined ? null : Number(row.action_value);
  const maxExec = Number(row.max_executions ?? 0);
  return {
    id: String(row.id),
    name: row.name,
    description: (row.description ?? null) as string | null,
    is_active: active,
    active,
    scope: row.scope ?? 'campaign',
    filter_name_contains: (row.filter_name_contains ?? null) as string | null,
    mode: row.mode ?? 'simulacao',
    condition: {
      metric: row.metric,
      operator: row.operator,
      value: threshold,
      period: row.period,
    },
    action: {
      type: row.action,
      params: actionValue === null ? {} : { value: actionValue },
    },
    metric: row.metric,
    operator: row.operator,
    threshold,
    period: row.period,
    action_value: actionValue,
    frequency: row.frequency ?? 'daily',
    max_executions_per_day: maxExec,
    max_executions: maxExec,
    last_executed_at: row.last_executed_at ?? null,
    executions_today: Number(row.executions_today ?? 0),
    created_at: row.created_at ?? null,
    updated_at: row.updated_at ?? null,
  };
}

function toNumberOrNull(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

/**
 * Extrai os campos da tabela a partir do body — aceita tanto o formato
 * aninhado da UI (condition/action/is_active/max_executions_per_day) quanto
 * o formato plano da tabela (metric/threshold/active/max_executions...).
 * Só devolve as chaves presentes no body (para PATCH parcial).
 */
function columnsFromBody(body: Record<string, any>): Record<string, unknown> {
  const cols: Record<string, unknown> = {};
  const cond = body.condition && typeof body.condition === 'object' ? body.condition : null;
  const act = body.action && typeof body.action === 'object' ? body.action : null;

  if (body.name !== undefined) cols.name = body.name;
  if (body.scope !== undefined) cols.scope = body.scope;
  if (body.frequency !== undefined) cols.frequency = body.frequency;
  if (body.description !== undefined) cols.description = body.description || null;
  if (body.filter_name_contains !== undefined) cols.filter_name_contains = body.filter_name_contains || null;
  if (body.mode !== undefined) cols.mode = body.mode === 'valendo' ? 'valendo' : 'simulacao';

  const metric = cond?.metric ?? body.metric;
  if (metric !== undefined) cols.metric = metric;
  const operator = cond?.operator ?? body.operator;
  if (operator !== undefined) cols.operator = operator;
  const threshold = cond?.value ?? body.threshold;
  if (threshold !== undefined) cols.threshold = Number(threshold);
  const period = cond?.period ?? body.period;
  if (period !== undefined) cols.period = period;

  if (act) {
    if (act.type !== undefined) cols.action = act.type;
    if (act.params && typeof act.params === 'object' && 'value' in act.params) {
      cols.action_value = toNumberOrNull(act.params.value);
    }
  } else if (typeof body.action === 'string') {
    cols.action = body.action;
  }
  if (body.action_value !== undefined) cols.action_value = toNumberOrNull(body.action_value);

  const active = body.is_active ?? body.active;
  if (active !== undefined) cols.active = active ? 1 : 0;

  const maxExec = body.max_executions_per_day ?? body.max_executions;
  if (maxExec !== undefined) cols.max_executions = Math.max(0, Math.trunc(Number(maxExec) || 0));

  return cols;
}

// GET — lista as regras
export async function GET(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  try {
    const rows = await d1Query('SELECT * FROM upfiy_rules ORDER BY created_at DESC');
    return NextResponse.json({ rules: rows.map(toRule) });
  } catch (err) {
    return NextResponse.json({ error: errorMessage(err) }, { status: 500 });
  }
}

// POST — cria nova regra
export async function POST(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const body = await request.json();
  if (!body?.name) return NextResponse.json({ error: 'name é obrigatório.' }, { status: 400 });

  const cols = columnsFromBody(body);
  if (!cols.metric || !cols.operator || cols.threshold === undefined || Number.isNaN(cols.threshold) || !cols.action) {
    return NextResponse.json(
      { error: 'Condição (métrica, operador e valor) e ação são obrigatórias.' },
      { status: 400 }
    );
  }

  try {
    const rows = await d1Query(
      `INSERT INTO upfiy_rules
         (id, name, description, filter_name_contains, active, scope, metric, operator, threshold, period, action, action_value, frequency, max_executions, mode)
       VALUES (?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING *`,
      [
        crypto.randomUUID(),
        cols.name,
        cols.description ?? null,
        cols.filter_name_contains ?? null,
        cols.scope ?? 'campaign',
        cols.metric,
        cols.operator,
        cols.threshold,
        cols.period ?? 'last_24_hours',
        cols.action,
        cols.action_value ?? null,
        cols.frequency ?? 'daily',
        cols.max_executions ?? 1,
        cols.mode ?? 'simulacao',
      ]
    );
    return NextResponse.json({ rule: rows[0] ? toRule(rows[0]) : null }, { status: 201 });
  } catch (err) {
    return NextResponse.json({ error: errorMessage(err) }, { status: 500 });
  }
}

// PATCH — atualiza regra por id
export async function PATCH(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const body = await request.json();
  const { id } = body ?? {};
  if (!id) return NextResponse.json({ error: 'id é obrigatório.' }, { status: 400 });

  const cols = columnsFromBody(body);
  if ('threshold' in cols && Number.isNaN(cols.threshold)) {
    return NextResponse.json({ error: 'Valor da condição inválido.' }, { status: 400 });
  }
  const keys = Object.keys(cols);
  if (keys.length === 0) return NextResponse.json({ ok: true });

  const sets = keys.map((k) => `${k} = ?`);
  sets.push('updated_at = CURRENT_TIMESTAMP');

  try {
    await d1Query(`UPDATE upfiy_rules SET ${sets.join(', ')} WHERE id = ?`, [...keys.map((k) => cols[k]), id]);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json({ error: errorMessage(err) }, { status: 500 });
  }
}

// DELETE — remove regra por id (query param)
export async function DELETE(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const { searchParams } = new URL(request.url);
  const id = searchParams.get('id');
  if (!id) return NextResponse.json({ error: 'id é obrigatório.' }, { status: 400 });

  try {
    await d1Query('DELETE FROM upfiy_rules WHERE id = ?', [id]);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json({ error: errorMessage(err) }, { status: 500 });
  }
}
