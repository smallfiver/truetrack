import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/supabase';
import { d1SafeQuery } from '@/lib/d1';
import { webhookUrl, inboundToken } from '@/lib/webhook-url';

/**
 * Webhooks de venda — gerenciados pelo Worker de rastreamento (https://track.seudominio.com).
 * O TrueTrack só LISTA a URL de cada plataforma e as estatísticas do que chegou no D1.
 */

const PLATFORMS = ['kirvano', 'kiwify', 'hotmart', 'perfectpay', 'monetizze', 'braip', 'eduzz', 'cartpanda'] as const;

// Plataformas que a aba Integrações → Webhooks sabe desenhar (platformInfo em
// src/app/dashboard/integrations/_components/types.ts). As demais vão só em `platforms`
// para não quebrar a tela.
const UI_PLATFORMS = new Set(['kirvano', 'kiwify', 'hotmart', 'perfectpay', 'monetizze', 'braip', 'eduzz', 'cartpanda']);

const MANAGED_MSG =
  'Os webhooks são gerenciados pelo Worker de rastreamento. Não é preciso criar nem remover nada no TrueTrack — ' +
  'basta configurar na plataforma de pagamento a URL indicada.';


function sqliteUtcToIso(v: string | null | undefined): string | null {
  if (!v) return null;
  const s = String(v).trim().replace(' ', 'T');
  const d = new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(s) ? s : `${s}Z`);
  return isNaN(d.getTime()) ? null : d.toISOString();
}

// GET — lista as URLs do Worker por plataforma + estatísticas dos últimos 30 dias
export async function GET(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const { rows, error } = await d1SafeQuery(
    `SELECT LOWER(platform) AS platform,
            COUNT(*) AS events,
            SUM(CASE WHEN event_name = 'purchase' THEN 1 ELSE 0 END) AS purchases,
            MAX(created_at) AS last_received_at
       FROM purchases
      WHERE created_at >= datetime('now', '-30 days')
      GROUP BY LOWER(platform)`
  );

  const stats = new Map(rows.map((r) => [String(r.platform), r]));
  const tok = await inboundToken();

  const platforms = await Promise.all(PLATFORMS.map(async (p) => {
    const s = stats.get(p);
    const events = Number(s?.events ?? 0);
    return {
      id: p,
      platform: p,
      webhook_url: await webhookUrl(p),
      // "Ativo" = chegou algum evento dessa plataforma nos últimos 30 dias
      active: events > 0,
      last_received_at: sqliteUtcToIso(s?.last_received_at),
      total_sales: Number(s?.purchases ?? 0),
      events_30d: events,
      managed_by: 'worker',
    };
  }));

  return NextResponse.json({
    webhooks: platforms.filter((p) => UI_PLATFORMS.has(p.platform)),
    platforms,
    period_days: 30,
    token: { ativo: !!tok.token && !tok.pendente, pendente: tok.pendente },
    message: tok.pendente
      ? 'Token de segurança gerado e ainda NÃO ativado: atualize a URL (com ?wtoken=) em TODAS as plataformas e depois ative. ' + MANAGED_MSG
      : MANAGED_MSG,
    ...(error ? { error: `Não foi possível ler as estatísticas do D1: ${error}` } : {}),
  });
}

// POST — não cria nada; devolve a URL do Worker para a plataforma pedida
export async function POST(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  let platform = '';
  try { platform = String((await request.json())?.platform ?? '').toLowerCase(); } catch { /* sem corpo */ }

  if (!(PLATFORMS as readonly string[]).includes(platform)) {
    return NextResponse.json(
      { error: `Plataforma não suportada pelo Worker de rastreamento. Suportadas: ${PLATFORMS.join(', ')}.`, message: MANAGED_MSG },
      { status: 400 }
    );
  }

  // Formato compatível com a tela (mostra a URL para copiar), sem gravar nada.
  return NextResponse.json({
    message: MANAGED_MSG,
    webhook: {
      id: platform,
      platform,
      webhook_url: await webhookUrl(platform),
      active: true,
      last_received_at: null,
      total_sales: 0,
      managed_by: 'worker',
    },
  });
}

// DELETE — nada a remover; o webhook vive na plataforma de pagamento + Worker
export async function DELETE(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  return NextResponse.json(
    {
      ok: false,
      message: `${MANAGED_MSG} Para parar de receber eventos, remova a URL do webhook no painel da plataforma de pagamento.`,
    },
    { status: 405 }
  );
}
