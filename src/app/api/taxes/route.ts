import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/supabase';
import { d1Query, type D1Row } from '@/lib/d1';

// Impostos e taxas do negócio — tabela `upfiy_tax_configs` no D1
// (negócio único, sem user_id).

function toTax(row: D1Row) {
  return {
    id: String(row.id),
    name: row.name,
    type: row.type,
    rate: Number(row.rate ?? 0),
    calculation_base: row.calculation_base ?? 'revenue',
    is_active: Number(row.is_active ?? 1) === 1,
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
    const rows = await d1Query('SELECT * FROM upfiy_tax_configs ORDER BY created_at ASC');
    return NextResponse.json({ taxes: rows.map(toTax) });
  } catch (err) {
    return NextResponse.json({ error: errorMessage(err) }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const body = await request.json();
  const { name, type, rate, calculation_base } = body;
  if (!name || !rate) return NextResponse.json({ error: 'name e rate obrigatórios' }, { status: 400 });
  try {
    const rows = await d1Query(
      `INSERT INTO upfiy_tax_configs (id, name, type, rate, calculation_base, is_active)
       VALUES (?, ?, ?, ?, ?, 1) RETURNING *`,
      [crypto.randomUUID(), name, type ?? 'fee', Number(rate), calculation_base ?? 'revenue']
    );
    return NextResponse.json({ tax: rows[0] ? toTax(rows[0]) : null });
  } catch (err) {
    return NextResponse.json({ error: errorMessage(err) }, { status: 500 });
  }
}

export async function PATCH(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const body = await request.json();
  const { id, is_active, name, rate } = body;
  if (!id) return NextResponse.json({ error: 'id obrigatório' }, { status: 400 });

  const sets: string[] = [];
  const params: unknown[] = [];
  if (is_active !== undefined) { sets.push('is_active = ?'); params.push(is_active ? 1 : 0); }
  if (name !== undefined) { sets.push('name = ?'); params.push(name); }
  if (rate !== undefined) { sets.push('rate = ?'); params.push(Number(rate)); }
  if (sets.length === 0) return NextResponse.json({ ok: true });

  try {
    await d1Query(`UPDATE upfiy_tax_configs SET ${sets.join(', ')} WHERE id = ?`, [...params, id]);
    return NextResponse.json({ ok: true });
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
    await d1Query('DELETE FROM upfiy_tax_configs WHERE id = ?', [id]);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json({ error: errorMessage(err) }, { status: 500 });
  }
}
