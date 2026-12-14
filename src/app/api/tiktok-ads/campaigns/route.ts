import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/supabase';
import { campanhasDaConta, listarContas, registrarErro, type TikTokCampaign } from '@/lib/tiktok-ads-d1';

// Campanhas + gasto ao vivo das contas TikTok ligadas. Uma conta com erro não derruba as outras.
// ?days=7 (padrão) — janela terminando hoje.
export async function GET(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const dias = Math.min(90, Math.max(1, Number(request.nextUrl.searchParams.get('days')) || 7));
  const fim = new Date();
  const inicio = new Date(fim.getTime() - (dias - 1) * 86_400_000);
  const dia = (d: Date) => d.toISOString().slice(0, 10);

  try {
    // ?product_id= → só as contas etiquetadas com o produto
    const produto = (request.nextUrl.searchParams.get('product_id') || '').trim().toLowerCase();
    const contas = (await listarContas(true)).filter((a) => !produto || a.products.some((p) => p.trim().toLowerCase() === produto));
    const campaigns: TikTokCampaign[] = [];
    const errors: { accountId: string; accountName: string; error: string }[] = [];
    await Promise.all(
      contas.map(async (acc) => {
        try {
          campaigns.push(...(await campanhasDaConta(acc, dia(inicio), dia(fim))));
          if (acc.lastError) await registrarErro(acc.id, null);
        } catch (e) {
          const msg = e instanceof Error ? e.message : String(e);
          errors.push({ accountId: acc.id, accountName: acc.name, error: msg });
          await registrarErro(acc.id, msg);
        }
      })
    );
    campaigns.sort((a, b) => b.spend - a.spend);
    return NextResponse.json({ days: dias, campaigns, errors });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
