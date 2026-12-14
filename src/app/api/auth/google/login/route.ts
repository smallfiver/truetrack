import { NextResponse } from 'next/server';

// Conectar Google Ads = fluxo do Worker do tracking (ver /api/auth/google).
export async function GET() {
  const base = (process.env.TRACKING_WORKER_URL || '').replace(/\/+$/, '');
  if (!base) return NextResponse.json({ error: 'TRACKING_WORKER_URL não configurado.' }, { status: 500 });
  return NextResponse.redirect(`${base}/oauth/google/connect-new`);
}
