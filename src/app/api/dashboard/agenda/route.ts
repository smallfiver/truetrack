import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/supabase';
import { d1Query } from '@/lib/d1';
import { garantirTabelasAgenda, regrasDasCampanhas } from '@/lib/agenda';

// AGENDA DE ORÇAMENTO. GET ?campanhas=cust:camp,… → regras dessas campanhas.
// POST { acao: 'salvar', itens: [{ id, pct, horaIni, horaFim, dias? }] }   cria/atualiza a regra (uma por campanha)
// POST { acao: 'desligar', id } | { acao: 'ligar', id } | { acao: 'remover', id }
// Quem muda o orçamento é o monitor da VPS, na hora marcada. Remover/desligar com o orçamento "subido" faz o monitor devolver o valor base.
const brl = (v: number) => 'R$ ' + Math.round(v).toLocaleString('pt-BR');

export async function GET(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const ids = (new URL(request.url).searchParams.get('campanhas') || '').split(',').filter(Boolean);
  try { return NextResponse.json({ regras: await regrasDasCampanhas(ids) }); }
  catch (e: any) { return NextResponse.json({ error: e?.message || 'Falha ao ler as agendas.' }, { status: 500 }); }
}

export async function POST(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const b = await request.json().catch(() => ({}));
  const quem = String(user.user_metadata?.name || user.email || 'painel');
  try {
    await garantirTabelasAgenda();
    if (b.acao === 'salvar') {
      const itens: { id: string; pct: number; horaIni: number; horaFim: number; dias?: number[] }[] = Array.isArray(b.itens) ? b.itens.slice(0, 30) : [];
      const resultados: { id: string; ok: boolean; erro?: string; base?: number; boost?: number }[] = [];
      for (const it of itens) {
        const [customerId, campaignId] = String(it.id).split(':');
        const pct = Number(it.pct), ini = Number(it.horaIni), fim = Number(it.horaFim);
        if (!/^\d+$/.test(customerId || '') || !/^\d+$/.test(campaignId || '')) { resultados.push({ id: it.id, ok: false, erro: 'Campanha inválida.' }); continue; }
        if (!(pct >= 5 && pct <= 100)) { resultados.push({ id: it.id, ok: false, erro: 'O aumento precisa ficar entre 5% e 100%.' }); continue; }
        if (!Number.isInteger(ini) || !Number.isInteger(fim) || ini < 0 || ini > 23 || fim < 0 || fim > 23 || ini === fim) { resultados.push({ id: it.id, ok: false, erro: 'Horários inválidos (use 0 a 23, início diferente do fim).' }); continue; }
        const dias = Array.isArray(it.dias) && it.dias.length && it.dias.length < 7 ? it.dias.filter((d) => Number.isInteger(d) && d >= 0 && d <= 6) : null;
        const meta = (await d1Query('SELECT name, budget, budget_rn, budget_shared FROM upfiy_campaign_meta WHERE customer_id = ? AND campaign_id = ?', [customerId, campaignId]).catch(() => [] as any[]))[0];
        if (!meta?.budget_rn) { resultados.push({ id: it.id, ok: false, erro: 'Ainda não conheço o orçamento desta campanha (espere a próxima sincronização).' }); continue; }
        if (Number(meta.budget_shared)) { resultados.push({ id: it.id, ok: false, erro: 'Orçamento compartilhado: mudaria outras campanhas junto. A agenda só funciona com orçamento próprio.' }); continue; }
        const existente = (await d1Query('SELECT id, base, estado FROM upfiy_agenda WHERE customer_id = ? AND campaign_id = ?', [customerId, campaignId]))[0];
        // Se a regra antiga está com o orçamento "subido", o valor base continua sendo o antigo (o atual no Google é o alto).
        const base = existente && existente.estado === 'subido' ? Number(existente.base) : Number(meta.budget);
        if (!(base >= 1)) { resultados.push({ id: it.id, ok: false, erro: 'Orçamento base inválido.' }); continue; }
        const boost = Math.round(base * (1 + pct / 100) * 100) / 100;
        await d1Query(
          `INSERT INTO upfiy_agenda (customer_id, campaign_id, campanha, base, boost, hora_ini, hora_fim, dias, ativo, criado_por)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
           ON CONFLICT(customer_id, campaign_id) DO UPDATE SET campanha = excluded.campanha, base = excluded.base, boost = excluded.boost, hora_ini = excluded.hora_ini,
             hora_fim = excluded.hora_fim, dias = excluded.dias, ativo = 1`,
          [customerId, campaignId, String(meta.name || campaignId), base, boost, ini, fim, dias ? JSON.stringify(dias) : null, quem]
        );
        resultados.push({ id: it.id, ok: true, base, boost });
      }
      return NextResponse.json({ ok: resultados.some((r) => r.ok), resultados });
    }
    const id = Number(b.id);
    if (!Number.isInteger(id)) return NextResponse.json({ error: 'Regra inválida.' }, { status: 400 });
    if (b.acao === 'desligar') { await d1Query('UPDATE upfiy_agenda SET ativo = 0 WHERE id = ?', [id]); return NextResponse.json({ ok: true, aviso: 'Desligada. Se o orçamento estava alto, o monitor o devolve ao valor base na próxima rodada.' }); }
    if (b.acao === 'ligar') { await d1Query('UPDATE upfiy_agenda SET ativo = 1 WHERE id = ?', [id]); return NextResponse.json({ ok: true }); }
    if (b.acao === 'remover') {
      const r = (await d1Query('SELECT estado, base FROM upfiy_agenda WHERE id = ?', [id]))[0];
      if (!r) return NextResponse.json({ ok: true });
      // Com o orçamento ALTO no Google, apagar a regra deixaria ele alto para sempre: primeiro desliga (o monitor devolve o valor base), depois remove.
      if (r.estado === 'subido') return NextResponse.json({ error: `O orçamento está no valor alto agora. Use "desligar": o monitor devolve ${brl(Number(r.base))}/dia na próxima rodada e depois você remove.` }, { status: 400 });
      await d1Query('DELETE FROM upfiy_agenda WHERE id = ?', [id]);
      return NextResponse.json({ ok: true });
    }
    return NextResponse.json({ error: 'Ação desconhecida.' }, { status: 400 });
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || 'Falha na agenda.' }, { status: 400 });
  }
}
