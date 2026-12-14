import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/supabase';
import { d1Query } from '@/lib/d1';
import { getCampaignsWithMetrics } from '@/lib/google-ads-d1';
import { subDays, format } from 'date-fns';
import Anthropic from '@anthropic-ai/sdk';
import { getAnthropicKey } from '@/lib/ai';

// ─── Fallback: lógica hardcoded quando API Claude não está disponível ─────────
function generateFallbackRecommendations(campaigns: any[]): any[] {
  const recs: any[] = [];
  for (const c of campaigns) {
    const spend = Number(c.spend) || 0;
    const revenue = Number(c.revenue) || 0;
    const conversions = Number(c.conversions) || 0;
    const roas = spend > 0 ? revenue / spend : 0;
    const cpa = conversions > 0 ? spend / conversions : 0;

    if (roas >= 4 && spend > 0) {
      recs.push({
        id: `rec_budget_${c.id}`,
        campaign_id: c.id, campaign_name: c.name,
        type: 'increase_budget',
        title: `Escalar — ROAS ${roas.toFixed(1)}x identificado`,
        description: `A campanha "${c.name}" está com ROAS excelente de ${roas.toFixed(2)}x. Aumente o orçamento em 20-30% gradualmente para capturar mais volume com rentabilidade.`,
        confidence: 0.88, priority: 'high',
        estimated_impact: {},
        impact_display: 'Escale aos poucos e acompanhe o CPA',
        status: 'pending', applied_at: null, created_at: new Date().toISOString(),
      });
    }
    if (roas > 0 && roas < 2 && spend > 100) {
      recs.push({
        id: `rec_pause_${c.id}`,
        campaign_id: c.id, campaign_name: c.name,
        type: 'pause_campaign',
        title: `Pausar — ROAS ${roas.toFixed(1)}x está abaixo da meta`,
        description: `A campanha "${c.name}" apresenta ROAS de ${roas.toFixed(2)}x. Abaixo do ponto de equilíbrio desejado (2x). Pause, revise o criativo e segmentação antes de reativar.`,
        confidence: 0.85, priority: 'high',
        estimated_impact: {},
        impact_display: `Gastou R$${Math.round(spend).toLocaleString('pt-BR')} no período com ROAS baixo`,
        status: 'pending', applied_at: null, created_at: new Date().toISOString(),
      });
    }
    if (cpa > 200 && conversions > 0) {
      recs.push({
        id: `rec_cpa_${c.id}`,
        campaign_id: c.id, campaign_name: c.name,
        type: 'optimize_targeting',
        title: `CPA R$${cpa.toFixed(0)} — otimizar segmentação`,
        description: `CPA de R$${cpa.toFixed(2)} na "${c.name}". Revise palavras-chave negativas, restrinja segmentação por device/hora e teste novos públicos lookalike.`,
        confidence: 0.78, priority: 'medium',
        estimated_impact: {},
        impact_display: `CPA atual R$${cpa.toFixed(0)}`,
        status: 'pending', applied_at: null, created_at: new Date().toISOString(),
      });
    }
  }
  return recs;
}

// ─── Geração com Claude (gestor de tráfego sênior em DR) ─────────────────────
async function generateClaudeRecommendations(campaigns: any[]): Promise<any[]> {
  const apiKey = await getAnthropicKey();
  if (!apiKey) return generateFallbackRecommendations(campaigns);

  const client = new Anthropic({ apiKey });

  const campaignData = campaigns.map((c) => ({
    id: c.id,
    nome: c.name,
    status: c.status,
    plataforma: c.platform ?? 'google',
    orcamento_diario: c.daily_budget,
    gasto_total: Number(c.spend) || 0,
    faturamento: Number(c.revenue) || 0,
    roas: Number(c.roas) || 0,
    conversoes: Number(c.conversions) || 0,
    cpa: Number(c.cpa) || 0,
    cliques: Number(c.clicks) || 0,
    ctr: Number(c.ctr) || 0,
  }));

  const systemPrompt = `Você é um gestor de tráfego sênior especializado em Direct Response com 10+ anos de experiência em Google Ads e Meta Ads. Suas análises são objetivas, data-driven e focadas em resultado imediato.

Princípios que você segue:
- ROAS mínimo aceitável: 3x. Abaixo disso, pausar ou cortar orçamento
- ROAS ≥ 5x: escalar agressivamente (20-50% de aumento de orçamento)
- CPA deve ser menor que 30% do ticket médio do produto
- Campanhas com gasto < R$50 ainda estão em fase de aprendizado — não pausar prematuramente
- Priorize ações de alto impacto imediato (escalar winners, pausar losers)
- Linguagem direta, sem rodeios, português brasileiro

Responda SOMENTE com um array JSON válido (sem markdown, sem texto extra) com as recomendações. Cada item deve ter:
{
  "campaign_id": string (id da campanha),
  "campaign_name": string,
  "type": "increase_budget" | "pause_campaign" | "optimize_targeting" | "test_creative" | "optimize_bid" | "scale_winner",
  "title": string (curto, direto — máx 60 chars),
  "description": string (explicação com dados específicos — máx 200 chars),
  "confidence": number (0.0 a 1.0),
  "priority": "high" | "medium" | "low",
  "impact_display": string (ex: "+R$ 1.200/mês", "Economia R$800", "-20% CPA")
}

Gere no máximo 8 recomendações. Foque no que tem maior impacto. Se não houver campanhas com problemas claros ou oportunidades óbvias, retorne array vazio [].`;

  try {
    const response = await client.messages.create({
      model: 'claude-sonnet-5',
      max_tokens: 2048,
      system: systemPrompt,
      messages: [{
        role: 'user',
        content: `Analise estas campanhas e retorne recomendações JSON:\n${JSON.stringify(campaignData, null, 2)}`,
      }],
    });

    const text = (response.content[0] as any).text?.trim() ?? '';

    // Extrai JSON da resposta (pode estar em blocos de código)
    const jsonMatch = text.match(/\[[\s\S]*\]/);
    if (!jsonMatch) return generateFallbackRecommendations(campaigns);

    const parsed: any[] = JSON.parse(jsonMatch[0]);

    // Normaliza resposta para o formato esperado pelo frontend
    return parsed.map((r, i) => ({
      id:            `rec_claude_${r.campaign_id}_${i}`,
      campaign_id:   r.campaign_id,
      campaign_name: r.campaign_name,
      type:          r.type ?? 'optimize_targeting',
      title:         r.title,
      description:   r.description,
      confidence:    Number(r.confidence) || 0.8,
      priority:      r.priority ?? 'medium',
      impact_display: r.impact_display ?? '',
      estimated_impact: {},
      status:        'pending',
      applied_at:    null,
      created_at:    new Date().toISOString(),
    }));
  } catch (err) {
    console.warn('[AI] Claude API error, usando fallback:', err);
    return generateFallbackRecommendations(campaigns);
  }
}

// ─── Campanhas dos últimos 14 dias: Google Ads (gasto) + D1 (vendas reais) ──
async function loadCampaigns() {
  const endDate = format(new Date(), 'yyyy-MM-dd');
  const startDate = format(subDays(new Date(), 13), 'yyyy-MM-dd');
  const [campaigns, sales] = await Promise.all([
    getCampaignsWithMetrics(startDate, endDate),
    d1Query(
      `SELECT utm_campaign, COUNT(*) AS n, SUM(__BRL__) AS revenue FROM purchases
       WHERE event_name = 'purchase' AND utm_campaign IS NOT NULL
         AND datetime(created_at, '-3 hours') >= ? GROUP BY utm_campaign`,
      [`${startDate} 00:00:00`]
    ),
  ]);
  const rev = new Map(sales.map((s) => [String(s.utm_campaign), { n: Number(s.n) || 0, revenue: Number(s.revenue) || 0 }]));
  return campaigns
    .filter((c) => c.status === 'ENABLED' || c.spend > 0)
    .map((c) => {
      const r = rev.get(c.campaignId) || { n: 0, revenue: 0 };
      return {
        id: `${c.customerId}:${c.campaignId}`,
        name: `${c.name} (${c.accountLabel})`,
        status: c.status,
        platform: 'google',
        daily_budget: c.dailyBudget,
        spend: c.spend,
        revenue: r.revenue,
        conversions: r.n,
        roas: c.spend > 0 ? r.revenue / c.spend : 0,
        cpa: r.n > 0 ? c.spend / r.n : 0,
        clicks: c.clicks,
        ctr: c.impressions > 0 ? (c.clicks / c.impressions) * 100 : 0,
      };
    });
}

// ─── GET — busca campanhas e gera recomendações com IA ───────────────────────
export async function GET(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  try {
    const campaigns = await loadCampaigns();
    const recs = await generateClaudeRecommendations(campaigns);

    const stored = await d1Query('SELECT campaign_id, type, status FROM upfiy_ai_recommendations');
    const storedMap = new Map(stored.map((r) => [`${r.campaign_id}_${r.type}`, r.status]));
    const enriched = recs.map((r) => ({ ...r, status: storedMap.get(`${r.campaign_id}_${r.type}`) ?? r.status }));

    const powered_by = (await getAnthropicKey()) ? 'claude' : 'fallback';
    return NextResponse.json({ recommendations: enriched, powered_by });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}

// ─── PATCH — atualiza status de uma recomendação ─────────────────────────────
export async function PATCH(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const { status, campaign_id, type } = await request.json();
  if (!status) return NextResponse.json({ error: 'status é obrigatório.' }, { status: 400 });

  if (campaign_id && type) {
    await d1Query(
      `INSERT INTO upfiy_ai_recommendations (id, user_id, campaign_id, type, status, updated_at)
       VALUES (?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
       ON CONFLICT(id) DO UPDATE SET status = excluded.status, updated_at = CURRENT_TIMESTAMP`,
      [`${campaign_id}_${type}`, user.id, campaign_id, type, status]
    );
  }
  return NextResponse.json({ ok: true });
}

