import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/supabase';
import { avisarGrupo } from '@/lib/wa-bridge';

// Quando se duplica uma campanha em VÁRIAS contas de uma vez, cada cópia é criada sem aviso e sai UM resumo só no grupo (em vez de um por conta).
// O texto é montado aqui a partir de nomes e números: a tela não manda texto livre.
export async function POST(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const b = await request.json().catch(() => ({}));
  const limpa = (v: unknown, n = 80) => String(v ?? '').replace(/[*_~`\n\r]/g, ' ').slice(0, n);
  const contas: string[] = Array.isArray(b.contas) ? b.contas.slice(0, 40).map((x: unknown) => limpa(x, 50)) : [];
  const erros = Number(b.erros) || 0;
  if (!contas.length) return NextResponse.json({ error: 'Nada para avisar.' }, { status: 400 });
  const quem = user.user_metadata?.name || user.email;
  const quando = new Date().toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  const texto = `📋 *Campanha duplicada em ${contas.length} conta(s)*\n${limpa(b.nome)}\n(cópia de ${limpa(b.origem)})\n` +
    contas.map((c) => `• ${c}`).join('\n') +
    `\n${b.ativar ? 'Ativas (aguardando aprovação do Google)' : 'Todas criadas PAUSADAS — revise e ative quando quiser'}${erros ? `\n⚠️ ${erros} conta(s) deram erro` : ''}\nSubido por ${limpa(quem, 40)} · ${quando}`;
  return NextResponse.json({ ok: await avisarGrupo(texto) });
}
