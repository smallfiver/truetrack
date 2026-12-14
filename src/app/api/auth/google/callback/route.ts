import { NextRequest, NextResponse } from 'next/server';

// O retorno do OAuth do Google agora cai no Worker do tracking
// (/oauth/google/callback), que grava a conta no D1. Esta rota só existe para
// quem ainda tiver um link antigo: manda de volta para Integrações.
export async function GET(request: NextRequest) {
  return NextResponse.redirect(new URL('/dashboard/integrations?google=reconecte', request.url));
}
