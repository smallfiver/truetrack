import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/supabase';
import { d1SafeQuery } from '@/lib/d1';
import { lerPeriodo } from '@/lib/periodo';

// MARCAS NO GRÁFICO — o que mudou em cada dia: regra que executou valendo, ação da IA aplicada,
// verba realocada, campanha criada pelo painel. Pra ligar "o lucro caiu aqui" com "foi quando X mudou".
// Lê só tabelas que já existem; tabela ausente devolve lista vazia (d1SafeQuery).

export async function GET(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const { startDate, endDate } = lerPeriodo(new URL(request.url).searchParams, 30);
  const dia = (col: string) => `substr(datetime(${col}, '-3 hours'), 1, 10)`;
  const janela = (col: string) => `${dia(col)} BETWEEN ? AND ?`;
  const p = [startDate, endDate];

  const [regras, ia, realoc, criadas] = await Promise.all([
    d1SafeQuery(`SELECT ${dia('created_at')} AS d, rule_name, action, campaign_name, before_value, after_value FROM upfiy_rule_executions
                 WHERE mode = 'valendo' AND result = 'ok' AND ${janela('created_at')} ORDER BY created_at DESC LIMIT 200`, p),
    d1SafeQuery(`SELECT ${dia('created_at')} AS d, tipo, campanha, antes, depois FROM upfiy_ia_acoes WHERE resultado = 'ok' AND ${janela('created_at')} ORDER BY created_at DESC LIMIT 200`, p),
    d1SafeQuery(`SELECT ${dia('created_at')} AS d, de_nome, de_depois, para_nome, para_depois, desfeito_em FROM upfiy_realocacoes WHERE ${janela('created_at')} ORDER BY created_at DESC LIMIT 100`, p),
    d1SafeQuery(`SELECT ${dia('updated_at')} AS d, product_name FROM upfiy_campaign_settings WHERE product_source = 'manual' AND ${janela('updated_at')} ORDER BY updated_at DESC LIMIT 100`, p),
  ]);

  const ACAO: Record<string, string> = { pause_campaign: 'pausou', enable_campaign: 'reativou', increase_budget: 'subiu orçamento', decrease_budget: 'baixou orçamento', set_budget: 'mudou orçamento', send_notification: 'avisou' };
  const TIPO_IA: Record<string, string> = { pausar: 'pausou', ativar: 'ativou', orcamento: 'orçamento', meta_cpa: 'meta de CPA', duplicar: 'duplicou', novo_teste: 'novo teste' };
  const marcas: { date: string; tipo: 'regra' | 'ia' | 'verba' | 'campanha'; texto: string }[] = [];
  for (const r of regras.rows) marcas.push({ date: String(r.d), tipo: 'regra', texto: `Regra "${r.rule_name}" ${ACAO[String(r.action)] || r.action} ${r.campaign_name}${r.before_value != null && r.after_value != null ? ` (R$ ${Number(r.before_value).toFixed(0)} → R$ ${Number(r.after_value).toFixed(0)})` : ''}` });
  for (const r of ia.rows) marcas.push({ date: String(r.d), tipo: 'ia', texto: `IA ${TIPO_IA[String(r.tipo)] || r.tipo} ${r.campanha}${r.antes && r.depois && r.tipo === 'orcamento' ? ` (${r.antes} → ${r.depois})` : ''}` });
  for (const r of realoc.rows) marcas.push({ date: String(r.d), tipo: 'verba', texto: `Verba: ${r.de_nome} → R$ ${Number(r.de_depois).toFixed(0)}/dia, ${r.para_nome} → R$ ${Number(r.para_depois).toFixed(0)}/dia${r.desfeito_em ? ' (desfeita)' : ''}` });
  for (const r of criadas.rows) marcas.push({ date: String(r.d), tipo: 'campanha', texto: `Campanha nova ligada a ${r.product_name}` });

  // Agrupa por dia pro gráfico (uma marca por dia, com a lista de textos).
  const porDia = new Map<string, { date: string; itens: { tipo: string; texto: string }[] }>();
  for (const m of marcas) porDia.set(m.date, porDia.get(m.date) || { date: m.date, itens: [] });
  for (const m of marcas) porDia.get(m.date)!.itens.push({ tipo: m.tipo, texto: m.texto });
  return NextResponse.json({ marcas: [...porDia.values()].sort((a, b) => a.date.localeCompare(b.date)) });
}
