import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/supabase';
import { d1Query } from '@/lib/d1';

/**
 * Contestação de conta — o TrueTrack NÃO contesta nada sozinho. A contestação de
 * verdade é feita no painel de contingência (painel externo, opcional),
 * rota `/conta/<123-456-7890>`. Aqui só devolvemos o link direto para a conta lá.
 *
 * URL pública do painel: env CONTINGENCIA_PANEL_URL. O fallback é o host da VPS
 * documentado em "D:\Anget Contestador\OPERACAO-VPS.md" (painel atrás do Caddy HTTPS).
 */
const DEFAULT_PANEL_URL = 'https://seu-painel-de-contingencia.exemplo.com';

function panelBaseUrl(): string {
  return (process.env.CONTINGENCIA_PANEL_URL || DEFAULT_PANEL_URL).trim().replace(/\/+$/, '');
}

/** 1234567890 → 123-456-7890 (formato de account_id no painel de contingência). */
function formatCustomerId(id: string | null | undefined): string | null {
  const digits = String(id ?? '').replace(/\D/g, '');
  if (digits.length !== 10) return null;
  return `${digits.slice(0, 3)}-${digits.slice(3, 6)}-${digits.slice(6)}`;
}

export async function POST(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  let body: any = {};
  try { body = await request.json(); } catch { /* corpo vazio */ }

  const accountId = body?.account_id != null ? String(body.account_id) : '';
  let customerId: string | null = formatCustomerId(body?.customer_id);
  let accountName: string = body?.account_name ?? '';

  // account_id vindo da página de Saúde = google_ads_accounts.id
  if (!customerId && accountId) {
    if (/^\d+$/.test(accountId) && accountId.replace(/\D/g, '').length !== 10) {
      try {
        const rows = await d1Query(
          'SELECT label, customer_id FROM google_ads_accounts WHERE id = ? LIMIT 1',
          [Number(accountId)]
        );
        if (rows[0]) {
          customerId = formatCustomerId(rows[0].customer_id);
          accountName = accountName || rows[0].label || '';
        }
      } catch (err: any) {
        return NextResponse.json({ error: `Erro ao consultar o banco: ${err.message}` }, { status: 500 });
      }
    } else {
      customerId = formatCustomerId(accountId);
    }
  }

  if (!customerId) {
    return NextResponse.json(
      { error: 'Conta não encontrada. Informe o account_id da conta (Saúde de Contas) ou o customer_id do Google Ads.' },
      { status: 404 }
    );
  }

  const base = panelBaseUrl();
  const contingenciaUrl = `${base}/conta/${customerId}`;
  const nome = accountName || `Conta ${customerId}`;

  // Formato compatível com o modal da página (AppealResult), mas o conteúdo
  // aponta para o painel de contingência em vez de gerar carta com IA.
  return NextResponse.json({
    contingencia_url: contingenciaUrl,
    customer_id: customerId,
    appeal_form_url: contingenciaUrl,
    platform: 'google',
    estimated_time: 'Acompanhe o prazo no painel de contingência',
    appeal_letter:
      `A contestação da ${nome} (${customerId}) é feita pelo painel de contingência, ` +
      `que já tem o histórico da conta, os modelos de contestação e acompanha a resposta do Google.\n\n` +
      `Abra: ${contingenciaUrl}`,
    checklist: [
      'Ter acesso ao painel de contingência (login do painel de contingência)',
      `Conta ${customerId} cadastrada no painel`,
    ],
    steps: [
      {
        step: 1,
        title: 'Abrir a conta no painel de contingência',
        description: `Página da conta ${customerId} com status, casos abertos e linha do tempo.`,
        url: contingenciaUrl,
      },
      {
        step: 2,
        title: 'Abrir ou acompanhar a contestação',
        description: 'Use o fluxo de contestação do painel; ele registra o caso e avisa quando o Google responder.',
        url: null,
      },
    ],
    tips: [
      'Se a conta não aparecer no painel, cadastre-a lá primeiro.',
      'A Saúde de Contas do TrueTrack é atualizada pelo monitor da VPS a cada 15 minutos.',
    ],
    message: 'Contestações são feitas no painel de contingência. Use o link retornado.',
  });
}
