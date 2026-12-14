import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/supabase';
import { d1Query } from '@/lib/d1';
import { acharProduto } from '@/lib/produtos';
import { findConnectedAccount, setCampaignBudget, setCampaignStatus, contaEstaSuspensa, RISCO_CONTA_SUSPENSA } from '@/lib/google-ads-d1';
import { lerModelo, criarTeste, modeloParaOutraConta } from '@/lib/google-ads-teste';
import { avisarGrupo } from '@/lib/wa-bridge';

// Executa UMA ação proposta pela IA — só depois do clique em "Aplicar" no cartão da conversa.
// Usa as mesmas funções dos botões do painel (pausar, orçamento, meta, duplicar, novo teste), com as
// mesmas travas do motor de regras: orçamento no máximo +30% / −50% por vez, mínimo R$ 5, nada em
// orçamento compartilhado, duplicar nasce pausada. Tudo fica em upfiy_ia_acoes e avisa o grupo.
export const maxDuration = 120;
const MAX_UP = 0.30, MAX_DOWN = 0.50;

async function garantirTabela() {
  await d1Query(`CREATE TABLE IF NOT EXISTS upfiy_ia_acoes (
    id INTEGER PRIMARY KEY AUTOINCREMENT, created_at DATETIME DEFAULT CURRENT_TIMESTAMP, user_email TEXT, produto TEXT,
    tipo TEXT, campanha_id TEXT, campanha TEXT, antes TEXT, depois TEXT, motivo TEXT, resultado TEXT)`);
}

export async function POST(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const b = await request.json().catch(() => ({}));
  const produto = await acharProduto(String(b.product || ''));
  if (!produto) return NextResponse.json({ error: 'Produto não encontrado.' }, { status: 404 });
  const a = b.acao || {};
  const [cid, camp] = String(a.campanha_id || '').split(':');
  if (!/^\d+$/.test(cid || '') || !/^\d+$/.test(camp || '')) return NextResponse.json({ error: 'Campanha inválida.' }, { status: 400 });
  const acc = await findConnectedAccount(cid);
  if (!acc) return NextResponse.json({ error: 'Conta não conectada.' }, { status: 404 });
  const meta = (await d1Query('SELECT name, status, budget, budget_shared FROM upfiy_campaign_meta WHERE customer_id = ? AND campaign_id = ?', [cid, camp]))[0];
  if (!meta) return NextResponse.json({ error: 'Campanha não encontrada na cópia local.' }, { status: 404 });
  const nomeCamp = String(meta.name);
  const quem = user.user_metadata?.name || user.email;
  await garantirTabela();

  let antes = '', depois = '', resumo = '';
  try {
    if (a.tipo === 'pausar' || a.tipo === 'ativar') {
      const status = a.tipo === 'pausar' ? 'PAUSED' : 'ENABLED';
      if (String(meta.status) === status) return NextResponse.json({ error: `A campanha já está ${status === 'PAUSED' ? 'pausada' : 'ativa'}.` }, { status: 400 });
      await setCampaignStatus(acc, camp, status);
      antes = String(meta.status); depois = status;
      resumo = `${a.tipo === 'pausar' ? '⏸️ Pausou' : '▶️ Ativou'} *${nomeCamp}*`;
    } else if (a.tipo === 'orcamento') {
      const atual = Number(meta.budget) || 0;
      const novo = Number(a.valor);
      if (!(novo >= 5)) return NextResponse.json({ error: 'Orçamento mínimo é R$ 5/dia.' }, { status: 400 });
      if (Number(meta.budget_shared) === 1) return NextResponse.json({ error: 'Orçamento compartilhado: mexer nele afeta outras campanhas. Faça no Google Ads.' }, { status: 400 });
      if (atual > 0 && (novo > atual * (1 + MAX_UP) + 0.01 || novo < atual * (1 - MAX_DOWN) - 0.01)) {
        return NextResponse.json({ error: `Trava: no máximo +30% ou −50% por vez (atual R$ ${atual.toFixed(0)} → entre R$ ${(atual * (1 - MAX_DOWN)).toFixed(0)} e R$ ${(atual * (1 + MAX_UP)).toFixed(0)}).` }, { status: 400 });
      }
      await setCampaignBudget(acc, camp, novo);
      antes = `R$ ${atual.toFixed(2)}`; depois = `R$ ${novo.toFixed(2)}`;
      resumo = `💰 Orçamento de *${nomeCamp}*: R$ ${atual.toFixed(0)} → R$ ${novo.toFixed(0)}/dia`;
    } else if (a.tipo === 'meta_cpa') {
      const v = Number(a.valor);
      if (!(v > 0)) return NextResponse.json({ error: 'Meta de CPA inválida.' }, { status: 400 });
      const ant = (await d1Query('SELECT cpa_target FROM upfiy_campaign_settings WHERE customer_id = ? AND campaign_id = ?', [cid, camp]))[0];
      await d1Query(
        `INSERT INTO upfiy_campaign_settings (customer_id, campaign_id, cpa_target, updated_at) VALUES (?, ?, ?, CURRENT_TIMESTAMP)
         ON CONFLICT(customer_id, campaign_id) DO UPDATE SET cpa_target = excluded.cpa_target, updated_at = CURRENT_TIMESTAMP`, [cid, camp, v]);
      antes = ant?.cpa_target != null ? `R$ ${Number(ant.cpa_target).toFixed(2)}` : 'sem meta'; depois = `R$ ${v.toFixed(2)}`;
      resumo = `🎯 Meta de CPA de *${nomeCamp}*: ${antes} → ${depois}`;
    } else if (a.tipo === 'duplicar' || a.tipo === 'novo_teste') {
      if (await contaEstaSuspensa(cid)) return NextResponse.json({ error: RISCO_CONTA_SUSPENSA }, { status: 400 });
      const lido = await lerModelo(acc, camp);
      const paraId = String(a.para_conta || '').replace(/\D/g, '');
      const outraConta = !!paraId && paraId !== cid;
      const destino = outraConta ? await findConnectedAccount(paraId) : acc;
      if (!destino) return NextResponse.json({ error: 'Conta de destino não conectada.' }, { status: 404 });
      const { modelo, avisos } = outraConta ? modeloParaOutraConta(lido) : { modelo: lido, avisos: [] as string[] };
      const hoje = new Date().toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: '2-digit' }).replace(/\//g, '.');
      const videos = a.tipo === 'duplicar'
        ? modelo.anuncio?.videos.filter((v) => v.youtubeId).map((v, i) => ({ id: v.youtubeId as string, rotulo: v.titulo || `V${i + 1}` })) || []
        : (Array.isArray(a.videos) ? a.videos : []).map(String).filter((v: string) => /^[A-Za-z0-9_-]{11}$/.test(v)).map((id: string, i: number) => ({ id, rotulo: `V${i + 1}` }));
      if (!videos.length) return NextResponse.json({ error: a.tipo === 'duplicar' ? 'Essa campanha não tem vídeo Demand Gen pra duplicar.' : 'Nenhum vídeo válido do YouTube.' }, { status: 400 });
      const nome = String(a.nome || '').trim() || (a.tipo === 'duplicar' ? `Cópia de ${modelo.nome} — ${hoje}` : `${modelo.nome.split(' ')[0]} - TESTE IA - ${hoje}`);
      const orc = a.valor > 0 ? Number(a.valor) : modelo.orcamentoDia;
      const r = await criarTeste(destino, modelo, { nome, orcamentoDia: orc, videos, ativar: false, targetCpa: null });
      await d1Query(`INSERT INTO upfiy_campaign_settings (customer_id, campaign_id, product_name, product_source, updated_at) VALUES (?, ?, ?, 'manual', CURRENT_TIMESTAMP)
        ON CONFLICT(customer_id, campaign_id) DO UPDATE SET product_name = excluded.product_name, product_source = 'manual', updated_at = CURRENT_TIMESTAMP`, [destino.customerId, r.campaignId, produto.name]);
      await d1Query(`INSERT OR REPLACE INTO upfiy_campaign_meta (customer_id, campaign_id, account_label, name, status, channel_type, bidding, budget, updated_at) VALUES (?, ?, ?, ?, 'PAUSED', 'DEMAND_GEN', ?, ?, CURRENT_TIMESTAMP)`,
        [destino.customerId, r.campaignId, destino.label || destino.customerId, nome, modelo.bidding, orc]);
      antes = nomeCamp; depois = `${nome} (${r.campaignId})${outraConta ? ` em ${destino.label || destino.customerId}` : ''}`;
      resumo = `📋 ${a.tipo === 'duplicar' ? 'Duplicou' : 'Criou teste de'} *${nomeCamp}* → *${nome}*${outraConta ? ` na conta *${destino.label || destino.customerId}*` : ''} (${videos.length} vídeo(s), R$ ${orc.toFixed(0)}/dia, PAUSADA — revise e ative)${avisos.length ? `\n⚠️ ${avisos.join('; ')}` : ''}`;
    } else {
      return NextResponse.json({ error: 'Ação desconhecida.' }, { status: 400 });
    }
  } catch (e) {
    const erro = e instanceof Error ? e.message : String(e);
    await d1Query('INSERT INTO upfiy_ia_acoes (user_email, produto, tipo, campanha_id, campanha, antes, depois, motivo, resultado) VALUES (?,?,?,?,?,?,?,?,?)',
      [user.email, produto.name, String(a.tipo), `${cid}:${camp}`, nomeCamp, antes, depois, String(a.motivo || '').slice(0, 240), `erro: ${erro.slice(0, 200)}`]).catch(() => {});
    return NextResponse.json({ error: erro }, { status: 400 });
  }

  await d1Query('INSERT INTO upfiy_ia_acoes (user_email, produto, tipo, campanha_id, campanha, antes, depois, motivo, resultado) VALUES (?,?,?,?,?,?,?,?,?)',
    [user.email, produto.name, String(a.tipo), `${cid}:${camp}`, nomeCamp, antes, depois, String(a.motivo || '').slice(0, 240), 'ok']).catch(() => {});
  const avisou = await avisarGrupo(`🤖 IA + ${quem} — ${produto.label || produto.name}\n${resumo}\nMotivo: ${String(a.motivo || '').slice(0, 200)}`);
  return NextResponse.json({ ok: true, resumo: resumo.replace(/\*/g, ''), avisouGrupo: avisou });
}
