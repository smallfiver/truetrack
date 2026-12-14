import { NextRequest, NextResponse } from 'next/server';
import { usuarioDaChave } from '@/lib/subidor/chave-mcp';
import { responderMcp } from '@/lib/subidor/mcp';

/** Conector MCP do Subidor. Endereço pessoal: /api/mcp/<chave> (gerado em /api/subir/chave-mcp). */
export const maxDuration = 300;

export async function POST(request: NextRequest, { params }: { params: Promise<{ chave: string }> }) {
  const user = await usuarioDaChave((await params).chave);
  if (!user) return NextResponse.json({ jsonrpc: '2.0', id: null, error: { code: -32001, message: 'Chave do conector inválida. Gere outra no TrueTrack.' } }, { status: 401 });
  let corpo: unknown;
  try { corpo = await request.json(); } catch { return NextResponse.json({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'JSON inválido' } }, { status: 400 }); }
  const lote = Array.isArray(corpo) ? corpo : [corpo];
  const respostas = (await Promise.all(lote.map((m) => responderMcp((m || {}) as Record<string, unknown>, user)))).filter(Boolean);
  if (!respostas.length) return new NextResponse(null, { status: 202 });
  return NextResponse.json(Array.isArray(corpo) ? respostas : respostas[0]);
}

export function GET() {
  return new NextResponse(null, { status: 405, headers: { Allow: 'POST' } });
}
