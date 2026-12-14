import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/supabase';
import { d1Query } from '@/lib/d1';
import { metricasCampanhas } from '@/lib/metricas-campanhas';

// GESTORES — quem cuida de qual conta do Google Ads, e como cada um está indo.
//
// Um gestor = nome + WhatsApp (com DDI, só dígitos). As contas ganham um `gestor_id`.
// O desempenho por gestor é a soma das campanhas das contas dele, com a MESMA conta de
// Campanhas Inteligentes e do ranking de ROI (lib/metricas-campanhas.ts).
// O monitor da VPS lê `upfiy_gestores` + `google_ads_accounts.gestor_id` pra mandar os
// alertas (furos, ROI) também no privado de cada gestor.

async function criarEsquema() {
  await d1Query(`CREATE TABLE IF NOT EXISTS upfiy_gestores (
    id INTEGER PRIMARY KEY AUTOINCREMENT, nome TEXT NOT NULL, whatsapp TEXT, ativo INTEGER DEFAULT 1,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP)`);
  try { await d1Query('ALTER TABLE google_ads_accounts ADD COLUMN gestor_id INTEGER'); } catch { /* já existe */ }
}
// Uma vez por processo: o CREATE/ALTER rodava em TODO pedido (2 idas ao D1 antes de qualquer leitura). A tabela continua
// garantida — a primeira chamada depois de subir o servidor confere; se falhar, a próxima tenta de novo.
let esquemaPronto: Promise<void> | null = null;
function garantirEsquema() {
  return (esquemaPronto ??= criarEsquema().catch((e) => { esquemaPronto = null; throw e; }));
}

const soDigitos = (v: unknown) => String(v || '').replace(/\D/g, '');

export async function GET(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  try {
    await garantirEsquema();
    const sp = new URL(request.url).searchParams;
    if (!sp.get('range') && !sp.get('days')) sp.set('range', '7d');
    const [gestores, contas, { campaigns, period }, statusRows] = await Promise.all([
      d1Query('SELECT id, nome, whatsapp, ativo FROM upfiy_gestores ORDER BY nome'),
      d1Query('SELECT id, customer_id, label, google_email, gestor_id, enabled FROM google_ads_accounts WHERE refresh_token IS NOT NULL ORDER BY label'),
      metricasCampanhas(sp, 7),
      d1Query('SELECT customer_id, account_status FROM ads_account_status'),
    ]);
    const status = new Map(statusRows.map((r) => [String(r.customer_id), String(r.account_status || '')]));
    const gestorDaConta = new Map(contas.map((c) => [String(c.customer_id), c.gestor_id == null ? null : Number(c.gestor_id)]));

    type Soma = { gasto: number; receita: number; vendas: number; ativas: number; campanhas: any[] };
    const somas = new Map<number | null, Soma>();
    const soma = (g: number | null) => somas.get(g) || somas.set(g, { gasto: 0, receita: 0, vendas: 0, ativas: 0, campanhas: [] }).get(g)!;
    for (const c of campaigns) {
      const g = gestorDaConta.has(c.customer_id) ? gestorDaConta.get(c.customer_id)! : null;
      const s = soma(g);
      s.gasto += c.spend; s.receita += c.revenue; s.vendas += c.sales;
      if (c.status === 'ENABLED' && !c.account_suspended) s.ativas += 1;
      if (c.spend > 0) s.campanhas.push(c);
    }
    const monta = (id: number | null, nome: string, whatsapp: string | null, ativo: boolean) => {
      const s = soma(id);
      const minhas = contas.filter((c) => (c.gestor_id == null ? null : Number(c.gestor_id)) === id);
      const piores = s.campanhas.filter((c) => c.profit < 0 && c.spend >= 50).sort((a, b) => a.profit - b.profit).slice(0, 3);
      const melhores = s.campanhas.filter((c) => c.profit > 0).sort((a, b) => b.profit - a.profit).slice(0, 3);
      return {
        id, nome, whatsapp, ativo,
        contas: minhas.map((c) => ({ id: Number(c.id), customer_id: String(c.customer_id), label: String(c.label || c.customer_id), suspensa: ['SUSPENDED', 'CANCELED', 'CLOSED'].includes(status.get(String(c.customer_id)) || '') })),
        gasto: s.gasto, receita: s.receita, lucro: s.receita - s.gasto, roas: s.gasto > 0 ? s.receita / s.gasto : null,
        vendas: s.vendas, ativas: s.ativas, cpa: s.vendas > 0 ? s.gasto / s.vendas : null,
        piores: piores.map((c) => ({ id: c.id, nome: c.name, conta: c.account_name, lucro: c.profit, roas: c.roas, veredito: c.veredito })),
        melhores: melhores.map((c) => ({ id: c.id, nome: c.name, conta: c.account_name, lucro: c.profit, roas: c.roas })),
      };
    };
    const lista = gestores.map((g) => monta(Number(g.id), String(g.nome), g.whatsapp ? String(g.whatsapp) : null, Number(g.ativo) === 1))
      .sort((a, b) => b.lucro - a.lucro);
    const semGestor = monta(null, 'Sem gestor', null, true);
    return NextResponse.json({
      period, gestores: lista, sem_gestor: semGestor,
      contas: contas.map((c) => ({ id: Number(c.id), customer_id: String(c.customer_id), label: String(c.label || c.customer_id), email: c.google_email || null, gestor_id: c.gestor_id == null ? null : Number(c.gestor_id), suspensa: ['SUSPENDED', 'CANCELED', 'CLOSED'].includes(status.get(String(c.customer_id)) || '') })),
    });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}

/**
 * POST { action: 'criar', nome, whatsapp } | { action: 'editar', id, nome?, whatsapp?, ativo? }
 *      | { action: 'remover', id } (as contas dele ficam sem gestor)
 *      | { action: 'atribuir', conta_id, gestor_id | null }
 */
export async function POST(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const b = await request.json().catch(() => ({}));
  try {
    await garantirEsquema();
    if (b.action === 'criar') {
      const nome = String(b.nome || '').trim();
      if (nome.length < 2) return NextResponse.json({ error: 'Nome do gestor muito curto.' }, { status: 400 });
      const wa = soDigitos(b.whatsapp);
      if (wa && wa.length < 10) return NextResponse.json({ error: 'WhatsApp inválido — use DDI + DDD + número, ex.: 5511999999999.' }, { status: 400 });
      const r = await d1Query('INSERT INTO upfiy_gestores (nome, whatsapp) VALUES (?, ?) RETURNING id', [nome, wa || null]);
      return NextResponse.json({ ok: true, id: r[0]?.id });
    }
    if (b.action === 'editar') {
      const id = Number(b.id);
      if (!id) return NextResponse.json({ error: 'id obrigatório' }, { status: 400 });
      const sets: string[] = [], params: any[] = [];
      if (typeof b.nome === 'string' && b.nome.trim()) { sets.push('nome = ?'); params.push(b.nome.trim()); }
      if (b.whatsapp !== undefined) { const wa = soDigitos(b.whatsapp); sets.push('whatsapp = ?'); params.push(wa || null); }
      if (typeof b.ativo === 'boolean') { sets.push('ativo = ?'); params.push(b.ativo ? 1 : 0); }
      if (!sets.length) return NextResponse.json({ error: 'Nada pra alterar.' }, { status: 400 });
      await d1Query(`UPDATE upfiy_gestores SET ${sets.join(', ')} WHERE id = ?`, [...params, id]);
      return NextResponse.json({ ok: true });
    }
    if (b.action === 'remover') {
      const id = Number(b.id);
      await d1Query('UPDATE google_ads_accounts SET gestor_id = NULL WHERE gestor_id = ?', [id]);
      await d1Query('DELETE FROM upfiy_gestores WHERE id = ?', [id]);
      return NextResponse.json({ ok: true });
    }
    if (b.action === 'atribuir') {
      const contaId = Number(b.conta_id);
      const gestorId = b.gestor_id == null || b.gestor_id === '' ? null : Number(b.gestor_id);
      if (!contaId) return NextResponse.json({ error: 'conta_id obrigatório' }, { status: 400 });
      await d1Query('UPDATE google_ads_accounts SET gestor_id = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?', [gestorId, contaId]);
      return NextResponse.json({ ok: true });
    }
    return NextResponse.json({ error: 'Ação desconhecida' }, { status: 400 });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
