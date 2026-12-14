import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/supabase';
import { d1Query } from '@/lib/d1';
import { KV_VIGIA, agendaVigia, type KvVigia } from '@/lib/agenda-vigia';

// SÓ LEITURA: os horários reais dos relatórios do vigia no WhatsApp (tela Notificações → Notificações de Relatório).
// Mudar horário é decisão do dono no servidor; esta rota não grava nada.
export async function GET(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  try {
    const rows = await d1Query(`SELECT key, value FROM kv_config WHERE key IN (${KV_VIGIA.map(() => '?').join(',')})`, [...KV_VIGIA]);
    const kv: KvVigia = Object.fromEntries(rows.map((r) => [String(r.key), String(r.value ?? '')]));
    return NextResponse.json({
      agenda: agendaVigia(kv),
      criativosLigado: (kv.AVISO_CRIATIVOS || '').toLowerCase() !== 'off' && !!(kv.GRUPO_CRIATIVOS || '').trim(),
    });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}
