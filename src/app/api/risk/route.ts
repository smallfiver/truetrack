import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/supabase';
import { d1Query } from '@/lib/d1';

// Nota de risco por conta — calculada de hora em hora pelo monitor da VPS (compute_risk).
export async function GET(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const rows = await d1Query("SELECT value FROM kv_config WHERE key = 'RISK_SCORES'");
  let data: any = { at: null, accounts: {} };
  try {
    data = JSON.parse(rows[0]?.value || '{}');
  } catch {}
  const accounts = Object.entries(data.accounts || {})
    .map(([id, r]: [string, any]) => ({ customer_id: id, ...r }))
    .sort((a: any, b: any) => (a.level === 'suspensa' ? 1 : 0) - (b.level === 'suspensa' ? 1 : 0) || b.score - a.score);
  return NextResponse.json({ at: data.at, accounts });
}
