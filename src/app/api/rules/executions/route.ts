import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/supabase';
import { d1Query } from '@/lib/d1';

// GET — o que as regras fizeram (ou fariam, em simulação), mais recente primeiro.
export async function GET(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const rows = await d1Query('SELECT * FROM upfiy_rule_executions ORDER BY id DESC LIMIT 100');
  return NextResponse.json({ executions: rows });
}
