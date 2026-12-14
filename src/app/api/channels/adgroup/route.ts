import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/supabase';
import { d1Query } from '@/lib/d1';
import { createChannelAdGroup, findConnectedAccount } from '@/lib/google-ads-d1';

// GET ?customer_id= — campanhas Demand Gen/Vídeo da conta (da cópia local).
export async function GET(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const cid = (new URL(request.url).searchParams.get('customer_id') || '').replace(/\D/g, '');
  const rows = await d1Query(
    `SELECT campaign_id, name, status FROM upfiy_campaign_meta
     WHERE customer_id = ? AND status IN ('ENABLED', 'PAUSED') AND channel_type IN ('DEMAND_GEN', 'VIDEO')
     ORDER BY status, name`,
    [cid]
  );
  return NextResponse.json({ campaigns: rows });
}

// POST { customer_id, campaign_id, channel_ids[] } — cria o grupo PAUSADO só com os canais vencedores.
export async function POST(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const b = await request.json().catch(() => ({}));
  const campaignId = String(b.campaign_id || '');
  const ids: string[] = (Array.isArray(b.channel_ids) ? b.channel_ids : [])
    .map((x: any) => String(x))
    .filter((x: string) => /^UC[\w-]{20,30}$/.test(x))
    .slice(0, 300);
  if (!/^\d+$/.test(campaignId) || ids.length === 0) return NextResponse.json({ error: 'Escolha a campanha e pelo menos 1 canal do YouTube' }, { status: 400 });
  const acc = await findConnectedAccount(String(b.customer_id || ''));
  if (!acc) return NextResponse.json({ error: 'Conta não conectada' }, { status: 400 });
  const day = new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 10).split('-').reverse().join('.');
  const name = `TrueTrack | Canais vencedores (${ids.length}) | ${day}`;
  try {
    const resourceName = await createChannelAdGroup(acc, campaignId, name, ids);
    return NextResponse.json({ ok: true, name, resourceName, channels: ids.length });
  } catch (err: any) {
    return NextResponse.json({ error: String(err.message || err).slice(0, 300) }, { status: 500 });
  }
}
