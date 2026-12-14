import { NextRequest, NextResponse } from 'next/server';

/**
 * Ingestão de webhooks APOSENTADA.
 *
 * Quem recebe os webhooks das plataformas de pagamento e grava as vendas no D1
 * (tabela `purchases`) é o Worker de rastreamento em https://track.seudominio.com.
 * O TrueTrack não grava nada aqui — receber aqui também duplicaria as vendas.
 */
const WORKER_BASE = (process.env.TRACKING_WORKER_URL || 'https://track.seudominio.com');

async function gone(params: Promise<{ platform: string }>) {
  const { platform } = await params;
  const key = String(platform ?? '').toLowerCase().replace(/[^a-z0-9_-]/g, '');
  const workerUrl = `${WORKER_BASE}/webhook/${key}`;
  return NextResponse.json(
    {
      ok: false,
      error: `Este endpoint foi desativado. O TrueTrack não recebe mais webhooks — configure a plataforma para enviar para ${workerUrl}.`,
      webhook_url: workerUrl,
    },
    { status: 410 }
  );
}

type Ctx = { params: Promise<{ platform: string }> };

export async function POST(_request: NextRequest, { params }: Ctx) { return gone(params); }
export async function GET(_request: NextRequest, { params }: Ctx) { return gone(params); }
export async function PUT(_request: NextRequest, { params }: Ctx) { return gone(params); }
