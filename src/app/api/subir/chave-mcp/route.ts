import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/supabase';
import { novaChave } from '@/lib/subidor/chave-mcp';

/** Gera o endereço pessoal do conector MCP (para ligar no Claude). Mostrado uma vez; gerar de novo invalida o anterior. */
export async function POST(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'not_authenticated' }, { status: 401 });
  const chave = await novaChave(user.id);
  // Atrás do Caddy o origin da requisição é localhost:3100: o endereço sai do domínio por onde a pessoa abriu o painel (NEXT_PUBLIC_APP_URL da VPS é um domínio velho).
  const host = request.headers.get('x-forwarded-host') || request.headers.get('host');
  const base = host && !/^(localhost|127\.)/.test(host) ? `https://${host}` : 'https://painel.seudominio.com';
  return NextResponse.json({ url: `${base.replace(/\/+$/, '')}/api/mcp/${chave}` });
}
