import { NextRequest, NextResponse } from 'next/server';
import { randomUUID } from 'node:crypto';
import { getUserFromRequest } from '@/lib/supabase';
import { d1Query } from '@/lib/d1';
import { findAccountForCampaign, findConnectedAccount, setCampaignBudget } from '@/lib/google-ads-d1';
import { avisarGrupo } from '@/lib/wa-bridge';
import { escalasRecentes, garantirTabelaEscalas, listarEscalas, registrarEscala, type Copia } from '@/lib/escalas';

// ESCALAR: registra e (no caso do orçamento) executa a escala. GET ?campanhas=cust:camp,… → escalas das últimas 24 h; GET ?lista=1 → histórico.
// POST { acao: 'orcamento', itens: [{ id: 'cust:camp', novo }] }           muda o orçamento diário no Google (com trava) e registra
// POST { acao: 'registrar', tipo: 'duplicar'|'lateralizar', origem: {id,nome,produto}, criadas: [...], orcamentoCopia }   registra cópias já criadas
// POST { acao: 'desfazer', id }                                              volta o orçamento ao valor de antes
// Sai UM aviso no grupo por operação (não um por campanha).
const brl = (v: number) => 'R$ ' + Math.round(v).toLocaleString('pt-BR');
const limpa = (v: unknown, n = 70) => String(v ?? '').replace(/[*_~`\n\r]/g, ' ').slice(0, n);
const quandoTxt = () => new Date().toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

export async function GET(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const sp = new URL(request.url).searchParams;
  try {
    if (sp.get('lista')) return NextResponse.json({ escalas: await listarEscalas(40) });
    const ids = (sp.get('campanhas') || '').split(',').filter(Boolean);
    return NextResponse.json({ recentes: await escalasRecentes(ids) });
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || 'Falha ao ler as escalas.' }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const b = await request.json().catch(() => ({}));
  const quem = String(user.user_metadata?.name || user.email || 'painel');
  try {
    await garantirTabelaEscalas();

    if (b.acao === 'orcamento') {
      const itens: { id: string; novo: number }[] = Array.isArray(b.itens) ? b.itens.slice(0, 50) : [];
      if (!itens.length) return NextResponse.json({ error: 'Nenhuma campanha.' }, { status: 400 });
      const grupo = randomUUID();
      const resultados: { id: string; ok: boolean; erro?: string; antes?: number; depois?: number; nome?: string; escalaId?: number }[] = [];
      for (const it of itens) {
        const [customerId, campaignId] = String(it.id).split(':');
        const novo = Math.round(Number(it.novo) * 100) / 100;
        if (!/^\d+$/.test(customerId || '') || !/^\d+$/.test(campaignId || '')) { resultados.push({ id: it.id, ok: false, erro: 'Campanha inválida.' }); continue; }
        const meta = (await d1Query('SELECT name, budget FROM upfiy_campaign_meta WHERE customer_id = ? AND campaign_id = ?', [customerId, campaignId]).catch(() => [] as any[]))[0];
        const antes = Number(meta?.budget) || 0;
        // Trava: o Google não aceita menos de R$ 1 e subir mais de 10x de uma vez é quase sempre erro de digitação.
        if (!(novo >= 1)) { resultados.push({ id: it.id, ok: false, erro: 'O Google Ads não aceita orçamento abaixo de R$ 1,00.' }); continue; }
        if (antes > 0 && novo > antes * 10) { resultados.push({ id: it.id, ok: false, erro: `Aumento acima de 10x (${brl(antes)} → ${brl(novo)}): confira o valor.` }); continue; }
        try {
          const acc = await findAccountForCampaign(customerId, campaignId);
          await setCampaignBudget(acc, campaignId, novo);
          const produto = (await d1Query('SELECT product_name FROM upfiy_campaign_settings WHERE customer_id = ? AND campaign_id = ?', [customerId, campaignId]).catch(() => [] as any[]))[0]?.product_name || null;
          const escalaId = await registrarEscala({ grupo, tipo: 'orcamento', usuario: quem, customerId, campaignId, campanha: String(meta?.name || campaignId), produto, orcamentoAntes: antes || null, orcamentoDepois: novo });
          resultados.push({ id: it.id, ok: true, antes, depois: novo, nome: String(meta?.name || campaignId), escalaId });
        } catch (e: any) {
          resultados.push({ id: it.id, ok: false, erro: e?.message || 'Erro' });
        }
      }
      const feitos = resultados.filter((r) => r.ok);
      let avisou = false;
      if (feitos.length) {
        const linhas = feitos.map((r) => `• ${limpa(r.nome)}: ${brl(r.antes || 0)} → ${brl(r.depois || 0)}${r.antes ? ` (${r.depois! >= r.antes ? '+' : '−'}${Math.abs(Math.round(((r.depois! - r.antes) / r.antes) * 100))}%)` : ''}`);
        avisou = await avisarGrupo(`⚡ *Escala de orçamento* — ${feitos.length} campanha(s)\n${linhas.join('\n')}\nO painel volta nelas em 24 h e 3 dias para dizer se manteve o resultado.\nPor ${limpa(quem, 40)} · ${quandoTxt()}`);
      }
      return NextResponse.json({ ok: feitos.length > 0, resultados, avisouGrupo: avisou });
    }

    if (b.acao === 'registrar') {
      const tipo = b.tipo === 'lateralizar' ? 'lateralizar' : 'duplicar';
      const [customerId, campaignId] = String(b.origem?.id || '').split(':');
      const criadas: Copia[] = Array.isArray(b.criadas) ? b.criadas.slice(0, 60).map((c: any) => ({ customerId: String(c.customerId), campaignId: String(c.campaignId), nome: limpa(c.nome, 120), conta: limpa(c.conta, 60) })).filter((c: Copia) => /^\d+$/.test(c.customerId) && /^\d+$/.test(c.campaignId)) : [];
      if (!/^\d+$/.test(customerId || '') || !/^\d+$/.test(campaignId || '') || !criadas.length) return NextResponse.json({ error: 'Nada para registrar.' }, { status: 400 });
      const orc = Number(b.orcamentoCopia) || null;
      await registrarEscala({ grupo: randomUUID(), tipo, usuario: quem, customerId, campaignId, campanha: limpa(b.origem?.nome, 120), produto: b.origem?.produto ? String(b.origem.produto) : null, orcamentoDepois: orc, copias: criadas });
      const contas = [...new Set(criadas.map((c) => c.conta))];
      const texto = tipo === 'lateralizar'
        ? `🧭 *Escala lateral* — ${limpa(b.origem?.nome)}\n${criadas.length} cópia(s) em ${contas.length} conta(s):\n${contas.slice(0, 15).map((c) => `• ${c}`).join('\n')}${contas.length > 15 ? '\n…' : ''}`
        : `📑 *Escala por cópia na mesma conta* — ${limpa(b.origem?.nome)}\n${criadas.length} cópia(s) em ${contas.join(', ')}`;
      const ativas = b.ativar === true;
      const avisou = await avisarGrupo(`${texto}\n${ativas ? 'Todas criadas ATIVAS (aguardando aprovação do Google)' : 'Todas criadas PAUSADAS'}${orc ? ` · ${brl(orc)}/dia cada` : ''}${ativas ? '' : ' — revise e ative'}. O painel acompanha o resultado depois que começarem a gastar.\nPor ${limpa(quem, 40)} · ${quandoTxt()}`);
      return NextResponse.json({ ok: true, avisouGrupo: avisou });
    }

    if (b.acao === 'desfazer') {
      const r = (await d1Query('SELECT id, tipo, customer_id, campaign_id, campanha, orcamento_antes, desfeita FROM upfiy_escalas WHERE id = ?', [Number(b.id)]))[0];
      if (!r) return NextResponse.json({ error: 'Escala não encontrada.' }, { status: 404 });
      if (r.tipo !== 'orcamento' || !(Number(r.orcamento_antes) >= 1)) return NextResponse.json({ error: 'Só dá para desfazer escala de orçamento.' }, { status: 400 });
      if (Number(r.desfeita)) return NextResponse.json({ error: 'Essa escala já foi desfeita.' }, { status: 400 });
      const acc = await findConnectedAccount(String(r.customer_id));
      if (!acc) return NextResponse.json({ error: 'Conta não conectada.' }, { status: 404 });
      await setCampaignBudget(acc, String(r.campaign_id), Number(r.orcamento_antes));
      await d1Query('UPDATE upfiy_escalas SET desfeita = 1 WHERE id = ?', [Number(r.id)]);
      const avisou = await avisarGrupo(`↩️ *Escala desfeita* — ${limpa(r.campanha)}\nOrçamento voltou para ${brl(Number(r.orcamento_antes))}/dia\nPor ${limpa(quem, 40)} · ${quandoTxt()}`);
      return NextResponse.json({ ok: true, avisouGrupo: avisou });
    }

    return NextResponse.json({ error: 'Ação desconhecida.' }, { status: 400 });
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || 'Falha na escala.' }, { status: 400 });
  }
}
