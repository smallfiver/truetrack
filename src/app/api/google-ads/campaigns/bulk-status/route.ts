import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/supabase';
import { findAccountForCampaign, setCampaignStatus } from '@/lib/google-ads-d1';

// Pausa/ativa campanhas DE VERDADE no Google Ads (a versão antiga só mudava o
// banco do TrueTrack). ids = "<customerId>:<campaignId>" (ou só o ID da campanha).
export async function PATCH(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const { ids, status } = (await request.json()) as { ids: string[]; status: 'ENABLED' | 'PAUSED' };
  if (!Array.isArray(ids) || ids.length === 0) {
    return NextResponse.json({ error: 'ids é obrigatório e deve ser um array não vazio.' }, { status: 400 });
  }
  if (status !== 'ENABLED' && status !== 'PAUSED') {
    return NextResponse.json({ error: 'status deve ser ENABLED ou PAUSED.' }, { status: 400 });
  }

  const results = await Promise.all(
    ids.map(async (raw) => {
      const [customerId, campaignId] = String(raw).includes(':') ? String(raw).split(':') : [null, String(raw)];
      try {
        const acc = await findAccountForCampaign(customerId, campaignId);
        await setCampaignStatus(acc, campaignId, status);
        return { id: raw, ok: true };
      } catch (err: any) {
        return { id: raw, ok: false, error: err.message };
      }
    })
  );

  const failed = results.filter((r) => !r.ok);
  return NextResponse.json(
    { ok: failed.length === 0, updated: results.length - failed.length, failed },
    { status: failed.length === results.length ? 400 : 200 }
  );
}
