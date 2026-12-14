import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/supabase';
import { d1Query } from '@/lib/d1';
import { findConnectedAccount, setCampaignBudget } from '@/lib/google-ads-d1';
import { metricasCampanhas } from '@/lib/metricas-campanhas';
import { avisarGrupo } from '@/lib/wa-bridge';

// REALOCAR VERBA — junta duas coisas que o painel já enxerga separadas:
//   quem PERDE (vende, mas ROAS < 0,8 em 7 dias, gasto ≥ R$ 150)
//   quem está PRESA pelo orçamento (lucrativa e o Google marca como LIMITED)
// e sugere: "tira R$ X/dia da A e põe na B". O botão aplica os DOIS orçamentos no Google Ads.
//
// Regras de segurança: nunca zera a perdedora (fica com no mínimo 30% ou R$ 20/dia); a ganhadora
// nunca sobe mais que 50% de uma vez (subir demais de uma vez reinicia o aprendizado do Google);
// só campanhas ativas, de contas vivas, com orçamento próprio (compartilhado não dá pra mexer
// sem afetar outras). Tudo fica registrado em upfiy_realocacoes com os valores antigos pra desfazer.

const ROAS_PERDE = 0.8, GASTO_MIN = 150, ROAS_GANHA = 1.5;

async function criarTabela() {
  await d1Query(`CREATE TABLE IF NOT EXISTS upfiy_realocacoes (
    id INTEGER PRIMARY KEY AUTOINCREMENT, created_at DATETIME DEFAULT CURRENT_TIMESTAMP, user_email TEXT,
    de_id TEXT, de_nome TEXT, de_antes REAL, de_depois REAL,
    para_id TEXT, para_nome TEXT, para_antes REAL, para_depois REAL, desfeito_em DATETIME)`);
}
// Uma vez por processo: o CREATE rodava em TODO pedido (uma ida ao D1 a mais). A tabela continua garantida — a primeira
// chamada depois de subir o servidor confere; se falhar, a próxima tenta de novo.
let tabelaPronta: Promise<void> | null = null;
function garantirTabela() {
  return (tabelaPronta ??= criarTabela().catch((e) => { tabelaPronta = null; throw e; }));
}

function sugestoes(campaigns: any[]) {
  const viva = (c: any) => c.status === 'ENABLED' && !c.account_suspended && !c.budget_shared && c.daily_budget > 0;
  const perdendo = campaigns
    .filter((c) => viva(c) && c.spend >= GASTO_MIN && c.sales >= 1 && c.roas < ROAS_PERDE)
    .sort((a, b) => a.profit - b.profit);
  const presas = campaigns
    .filter((c) => viva(c) && c.limited_by_budget && c.sales >= 3 && (c.cpa_target ? c.cpa <= c.cpa_target * 1.1 : c.roas >= ROAS_GANHA))
    .sort((a, b) => b.roas - a.roas);
  const usadas = new Set<string>();
  const pares: any[] = [];
  for (const de of perdendo) {
    const para = presas.find((p) => !usadas.has(p.id) && p.product_id === de.product_id) || presas.find((p) => !usadas.has(p.id));
    if (!para) break;
    usadas.add(para.id);
    // tira metade da perdedora (sem cair abaixo de 30% ou R$ 20); a ganhadora sobe no máximo 50%
    const tirar = Math.min(de.daily_budget * 0.5, Math.max(0, de.daily_budget - Math.max(20, de.daily_budget * 0.3)));
    const por = Math.min(tirar, para.daily_budget * 0.5);
    if (por < 10) continue;
    pares.push({
      de: { id: de.id, nome: de.name, conta: de.account_name, produto: de.product_id, orcamento: de.daily_budget, novo: Math.round(de.daily_budget - por), roas: de.roas, lucro7d: de.profit, vendas: de.sales },
      para: { id: para.id, nome: para.name, conta: para.account_name, produto: para.product_id, orcamento: para.daily_budget, novo: Math.round(para.daily_budget + por), roas: para.roas, lucro7d: para.profit, vendas: para.sales, cpa: para.cpa, cpa_target: para.cpa_target },
      valor: Math.round(por),
      mesma_oferta: de.product_id === para.product_id,
      // estimativa simples: a ganhadora mantém o ROAS dela no dinheiro extra; a perdedora deixa de perder proporcionalmente
      ganho_estimado_dia: Math.round(por * (para.roas - 1) + por * (1 - de.roas)),
    });
  }
  return { pares, perdendo: perdendo.length, presas: presas.length };
}

export async function GET(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  try {
    const sp = new URL(request.url).searchParams;
    if (!sp.get('range') && !sp.get('days')) sp.set('range', '7d');
    // A conta das campanhas e o histórico não dependem um do outro: saem juntos.
    const [{ campaigns }, historico] = await Promise.all([
      metricasCampanhas(sp, 7),
      garantirTabela().then(() => d1Query('SELECT * FROM upfiy_realocacoes ORDER BY id DESC LIMIT 10')),
    ]);
    return NextResponse.json({ ...sugestoes(campaigns), historico });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}

/** POST { de_id, de_novo, para_id, para_novo } aplica os dois orçamentos; POST { desfazer: <id> } volta os antigos. */
export async function POST(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const b = await request.json().catch(() => ({}));
  await garantirTabela();

  const aplicar = async (id: string, valor: number) => {
    const [cid, camp] = String(id).split(':');
    if (!/^\d+$/.test(cid || '') || !/^\d+$/.test(camp || '')) throw new Error(`Campanha inválida: ${id}`);
    if (!(valor >= 5)) throw new Error('Orçamento mínimo é R$ 5/dia.');
    const acc = await findConnectedAccount(cid);
    if (!acc) throw new Error('Conta não conectada.');
    await setCampaignBudget(acc, camp, valor);
  };

  try {
    if (b.desfazer) {
      const r = (await d1Query('SELECT * FROM upfiy_realocacoes WHERE id = ? AND desfeito_em IS NULL', [Number(b.desfazer)]))[0];
      if (!r) return NextResponse.json({ error: 'Realocação não encontrada ou já desfeita.' }, { status: 404 });
      await aplicar(String(r.de_id), Number(r.de_antes));
      await aplicar(String(r.para_id), Number(r.para_antes));
      await d1Query('UPDATE upfiy_realocacoes SET desfeito_em = CURRENT_TIMESTAMP WHERE id = ?', [Number(r.id)]);
      await avisarGrupo(`↩️ Realocação desfeita por ${user.email}\n${r.de_nome}: volta pra R$ ${Number(r.de_antes).toFixed(0)}/dia\n${r.para_nome}: volta pra R$ ${Number(r.para_antes).toFixed(0)}/dia`);
      return NextResponse.json({ ok: true });
    }

    const deNovo = Number(b.de_novo), paraNovo = Number(b.para_novo);
    const meta = new Map((await d1Query('SELECT customer_id, campaign_id, name, budget FROM upfiy_campaign_meta')).map((m) => [`${m.customer_id}:${m.campaign_id}`, m]));
    const de = meta.get(String(b.de_id)), para = meta.get(String(b.para_id));
    if (!de || !para) return NextResponse.json({ error: 'Campanha não encontrada na cópia local.' }, { status: 404 });
    if (paraNovo > Number(para.budget) * 1.5 + 1) return NextResponse.json({ error: 'A ganhadora não pode subir mais que 50% de uma vez (o Google reinicia o aprendizado).' }, { status: 400 });

    await aplicar(String(b.de_id), deNovo);
    try {
      await aplicar(String(b.para_id), paraNovo);
    } catch (e) {
      await aplicar(String(b.de_id), Number(de.budget)).catch(() => {}); // desfaz a primeira se a segunda falhar
      throw e;
    }
    const ins = await d1Query(
      `INSERT INTO upfiy_realocacoes (user_email, de_id, de_nome, de_antes, de_depois, para_id, para_nome, para_antes, para_depois) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`,
      [user.email, String(b.de_id), String(de.name), Number(de.budget), deNovo, String(b.para_id), String(para.name), Number(para.budget), paraNovo]);
    const quem = user.user_metadata?.name || user.email;
    await avisarGrupo(`🔀 Verba realocada por ${quem}\n− ${de.name}: R$ ${Number(de.budget).toFixed(0)} → R$ ${deNovo.toFixed(0)}/dia\n+ ${para.name}: R$ ${Number(para.budget).toFixed(0)} → R$ ${paraNovo.toFixed(0)}/dia\nDá pra desfazer no painel.`);
    return NextResponse.json({ ok: true, id: ins[0]?.id ?? null });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 400 });
  }
}
