import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/supabase';
import { d1Query, type D1Row } from '@/lib/d1';

// Despesas avulsas/recorrentes do negócio — tabela `upfiy_expenses` no D1
// (negócio único, sem user_id).

function toExpense(row: D1Row) {
  return {
    id: String(row.id),
    description: row.description,
    type: row.type ?? 'unico',
    category: row.category ?? 'Outros',
    date: row.date,
    value: Number(row.value ?? 0),
    created_at: row.created_at ?? null,
  };
}

function errorMessage(err: unknown) {
  return err instanceof Error ? err.message : String(err);
}

export async function GET(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  try {
    const rows = await d1Query('SELECT * FROM upfiy_expenses ORDER BY date DESC, created_at DESC');
    return NextResponse.json({ expenses: rows.map(toExpense) });
  } catch (err) {
    return NextResponse.json({ error: errorMessage(err) }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const body = await request.json();
  const { description, type, category, date, value } = body;
  if (!description || !value) return NextResponse.json({ error: 'description e value obrigatórios' }, { status: 400 });
  try {
    const rows = await d1Query(
      `INSERT INTO upfiy_expenses (id, description, type, category, date, value)
       VALUES (?, ?, ?, ?, ?, ?) RETURNING *`,
      [
        crypto.randomUUID(),
        description,
        type ?? 'unico',
        category ?? 'Outros',
        date ?? new Date().toISOString().split('T')[0],
        Number(value),
      ]
    );
    return NextResponse.json({ expense: rows[0] ? toExpense(rows[0]) : null });
  } catch (err) {
    return NextResponse.json({ error: errorMessage(err) }, { status: 500 });
  }
}

// Editar uma despesa que ja existe (antes so dava para apagar e cadastrar de novo).
export async function PATCH(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const body = await request.json();
  const { id, description, type, category, date, value } = body;
  if (!id) return NextResponse.json({ error: 'id obrigatório' }, { status: 400 });

  const campos: string[] = [];
  const params: unknown[] = [];
  const por = (coluna: string, valor: unknown) => {
    if (valor === undefined || valor === null || valor === '') return;
    campos.push(`${coluna} = ?`);
    params.push(valor);
  };
  por('description', description);
  por('type', type);
  por('category', category);
  por('date', date);
  if (value !== undefined && value !== null && value !== '') {
    const n = Number(value);
    if (!Number.isFinite(n) || n < 0) return NextResponse.json({ error: 'valor inválido' }, { status: 400 });
    campos.push('value = ?');
    params.push(n);
  }
  if (!campos.length) return NextResponse.json({ error: 'nada para alterar' }, { status: 400 });

  try {
    params.push(id);
    const rows = await d1Query(`UPDATE upfiy_expenses SET ${campos.join(', ')} WHERE id = ? RETURNING *`, params);
    if (!rows[0]) return NextResponse.json({ error: 'despesa não encontrada' }, { status: 404 });
    return NextResponse.json({ expense: toExpense(rows[0]) });
  } catch (err) {
    return NextResponse.json({ error: errorMessage(err) }, { status: 500 });
  }
}

export async function DELETE(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const { searchParams } = new URL(request.url);
  const id = searchParams.get('id');
  if (!id) return NextResponse.json({ error: 'id obrigatório' }, { status: 400 });
  try {
    await d1Query('DELETE FROM upfiy_expenses WHERE id = ?', [id]);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json({ error: errorMessage(err) }, { status: 500 });
  }
}
