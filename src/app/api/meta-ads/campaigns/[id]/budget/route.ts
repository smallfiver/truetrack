import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/supabase';
import { BudgetLevelError, findAccountForMetaCampaign, setMetaCampaignDailyBudget } from '@/lib/meta-ads-d1';

// Muda o orçamento diário DE VERDADE no Meta Ads (nível campanha / CBO).
// id = ID da campanha, ou "act_123:456". Body: { daily_budget: number (em reais) }.
// Se o orçamento estiver nos conjuntos (ABO) ou for vitalício, devolve 409 com
// a explicação — não existe orçamento diário de campanha para mudar.
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const { id } = await params;

  try {
    const { daily_budget } = (await request.json().catch(() => ({}))) as { daily_budget?: unknown };
    const budget = Number(daily_budget);
    if (daily_budget === undefined || daily_budget === null || isNaN(budget) || budget <= 0) {
      return NextResponse.json({ error: 'daily_budget deve ser um número maior que zero.' }, { status: 400 });
    }

    const { acc, campaignId } = await findAccountForMetaCampaign(decodeURIComponent(id));
    await setMetaCampaignDailyBudget(acc, campaignId, budget);

    return NextResponse.json({
      success: true,
      campaign_id: campaignId,
      new_budget: budget,
      currency: acc.currency || 'BRL',
      budget_level: 'campaign_daily',
      message: 'Orçamento diário atualizado no Meta Ads.',
    });
  } catch (err: any) {
    if (err instanceof BudgetLevelError) {
      return NextResponse.json({ error: err.message, budget_level: err.level }, { status: 409 });
    }
    return NextResponse.json({ error: err.message || 'Erro ao atualizar orçamento.' }, { status: 400 });
  }
}
