import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/supabase';
import { d1Query } from '@/lib/d1';

// POST — liga campanhas do Google Ads a um produto (ou desliga, com product_id null).
// Body: { product_id: string | null  (= nome do produto), campaign_ids: ["<customerId>:<campaignId>"] }
export async function POST(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const { product_id, campaign_ids } = await request.json().catch(() => ({}));
  if (!Array.isArray(campaign_ids) || campaign_ids.length === 0) {
    return NextResponse.json({ error: 'campaign_ids é obrigatório.' }, { status: 400 });
  }

  for (const raw of campaign_ids) {
    const [customerId, campaignId] = String(raw).split(':');
    // Google: "<customerId>:<campaignId>"; Meta: "act_<conta>:<campaignId>"
    if (!/^(act_)?\d+$/.test(customerId || '') || !/^\d+$/.test(campaignId || '')) {
      return NextResponse.json({ error: `Campanha inválida: ${raw}` }, { status: 400 });
    }
    // product_source = 'manual': decisão de uma pessoa. O vigia (sync_campaign_products)
    // liga campanha a produto sozinho pelo domínio do anúncio, mas NUNCA passa por
    // cima de uma ligação manual — nem de um "desligar" manual (product_name nulo).
    await d1Query(
      `INSERT INTO upfiy_campaign_settings (customer_id, campaign_id, product_name, product_source, updated_at)
       VALUES (?, ?, ?, 'manual', CURRENT_TIMESTAMP)
       ON CONFLICT(customer_id, campaign_id) DO UPDATE SET product_name = excluded.product_name,
         product_source = 'manual', updated_at = CURRENT_TIMESTAMP`,
      [customerId, campaignId, product_id || null]
    );
  }

  return NextResponse.json({ ok: true, assigned: campaign_ids.length });
}
