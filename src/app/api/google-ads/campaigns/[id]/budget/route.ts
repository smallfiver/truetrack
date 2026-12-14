import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/supabase';
import { findAccountForCampaign, setCampaignBudget } from '@/lib/google-ads-d1';

// Muda o orçamento diário DE VERDADE no Google Ads (a versão antiga só logava).
// id = ID da campanha no Google, ou "<customerId>:<campaignId>".
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const { id } = await params;
  const [customerId, campaignId] = id.includes(':') ? id.split(':') : [null, id];

  try {
    const { daily_budget, currency = 'BRL' } = (await request.json()) as { daily_budget?: unknown; currency?: string };
    const budget = Number(daily_budget);
    if (daily_budget === undefined || daily_budget === null || isNaN(budget) || budget <= 0) {
      return NextResponse.json({ error: 'daily_budget deve ser um número maior que zero.' }, { status: 400 });
    }
    if (budget < 1) {
      return NextResponse.json({ error: 'O Google Ads não aceita orçamento diário abaixo de R$ 1,00.' }, { status: 400 });
    }

    const acc = await findAccountForCampaign(customerId, campaignId);
    await setCampaignBudget(acc, campaignId, budget);

    return NextResponse.json({
      success: true,
      campaign_id: campaignId,
      new_budget: budget,
      currency,
      message: 'Orçamento atualizado no Google Ads.',
    });
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Erro ao atualizar orçamento.' }, { status: 400 });
  }
}

// A tabela de campanhas (CampanhasInteligentes) chama com PATCH e a tela da campanha com POST: a rota aceita os dois.
// Antes só havia POST, e o PATCH voltava 405 sem corpo — a tela dizia "o Google Ads recusou" sem nem ter consultado o Google.
export const PATCH = POST;
