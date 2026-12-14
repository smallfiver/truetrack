import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/supabase';
import { findAccountForMetaCampaign, setMetaCampaignStatus } from '@/lib/meta-ads-d1';

// Pausa/ativa campanhas DE VERDADE no Meta Ads.
// Body: { ids: ["act_123:456" | "456"], status: "ENABLED"|"PAUSED"|"ACTIVE" }
// (aceita também o formato antigo { campaignIds, status }).
export async function PATCH(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const body = (await request.json().catch(() => ({}))) as { ids?: string[]; campaignIds?: string[]; status?: string };
  const ids = body.ids ?? body.campaignIds;
  if (!Array.isArray(ids) || ids.length === 0) {
    return NextResponse.json({ error: 'ids é obrigatório e deve ser um array não vazio.' }, { status: 400 });
  }
  const status = body.status === 'ENABLED' || body.status === 'ACTIVE' ? 'ACTIVE' : body.status === 'PAUSED' ? 'PAUSED' : null;
  if (!status) {
    return NextResponse.json({ error: 'status deve ser ENABLED/ACTIVE ou PAUSED.' }, { status: 400 });
  }

  const results = await Promise.all(
    ids.map(async (raw) => {
      try {
        const { acc, campaignId } = await findAccountForMetaCampaign(String(raw));
        await setMetaCampaignStatus(acc, campaignId, status);
        return { id: String(raw), ok: true };
      } catch (err: any) {
        return { id: String(raw), ok: false, error: err.message as string };
      }
    })
  );

  const failed = results.filter((r) => !r.ok).map((r) => ({ id: r.id, error: r.error ?? 'Erro' }));
  return NextResponse.json(
    { ok: failed.length === 0, updated: results.length - failed.length, failed },
    { status: failed.length === results.length ? 400 : 200 }
  );
}
