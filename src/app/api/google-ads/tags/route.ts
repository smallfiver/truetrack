import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/supabase';
import { d1Query } from '@/lib/d1';
import { lerPeriodo } from '@/lib/periodo';
import { listLiveAccounts, listConversionActions, gaqlForAccount, ehNossaAcao, NOME_TAG_UPFIY } from '@/lib/google-ads-d1';

// Inventário das nossas tags (ações de conversão) em cada conta do Google Ads: onde está, como se chama, se guia o lance,
// quanto contou no período, quanto o nosso sistema entregou e quando foi a última entrega. Só leitura.
const cache = new Map<string, { at: number; data: unknown }>();

type Aviso = { nivel: 'erro' | 'atencao' | 'info'; texto: string };

export async function GET(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const sp = new URL(request.url).searchParams;
  const { startDate, endDate, days, desdeUtc, ateUtc } = lerPeriodo(sp, 30);
  const chave = `${startDate}:${endDate}`;
  const hit = cache.get(chave);
  if (hit && Date.now() - hit.at < 15 * 60_000 && !sp.get('fresh')) return NextResponse.json(hit.data);

  const [contas, entregas] = await Promise.all([
    listLiveAccounts(),
    d1Query(
      `SELECT m.customer_id AS cid, SUM(CASE WHEN c.status = 'sent' THEN 1 ELSE 0 END) AS enviadas,
              SUM(CASE WHEN c.status = 'error' THEN 1 ELSE 0 END) AS recusadas, MAX(CASE WHEN c.status = 'sent' THEN c.created_at END) AS ultima
       FROM purchases p
       CROSS JOIN conversions_log c ON c.transaction_id = p.transaction_id
       CROSS JOIN upfiy_campaign_meta m ON m.campaign_id = p.utm_campaign
       WHERE p.event_name = 'purchase' AND c.destination = 'google_ads' AND p.created_at BETWEEN ? AND ? GROUP BY m.customer_id`,
      // CROSS JOIN fixa a ordem: parte das vendas do período e acha o envio pelo índice idx_convlog_transaction.
      // Na ordem que o banco escolhia sozinho (campanhas → todos os envios → venda) lia 635 mil linhas para devolver uma dúzia.
      [desdeUtc, ateUtc]
    ).catch(() => [] as any[]),
  ]);
  const entregaPor = new Map(entregas.map((e: any) => [String(e.cid), e]));

  const linhas = await Promise.all((contas as any[]).map(async (acc) => {
    const cid = String(acc.customerId);
    const ent: any = entregaPor.get(cid);
    const base = { customerId: cid, conta: String(acc.label || cid), enviadas: Number(ent?.enviadas) || 0, recusadas: Number(ent?.recusadas) || 0, ultimaEntrega: (ent?.ultima as string) || null };
    try {
      const [acoes, metricas, termosRows] = await Promise.all([
        listConversionActions(acc),
        gaqlForAccount(acc, `SELECT segments.conversion_action, metrics.all_conversions FROM customer WHERE segments.date BETWEEN '${startDate}' AND '${endDate}'`).catch(() => [] as any[]),
        // Termos de dados do cliente (Conversões otimizadas): campo ausente na resposta = não aceitos. null = não consegui ler.
        gaqlForAccount(acc, 'SELECT customer.conversion_tracking_setting.accepted_customer_data_terms FROM customer LIMIT 1').catch(() => null as any),
      ]);
      const termos: boolean | null = termosRows ? Boolean(termosRows[0]?.customer?.conversionTrackingSetting?.acceptedCustomerDataTerms) : null;
      const contou = new Map<string, number>();
      for (const m of metricas) {
        const id = String(m.segments?.conversionAction || '').split('/').pop() || '';
        contou.set(id, (contou.get(id) || 0) + (Number(m.metrics?.allConversions) || 0));
      }
      const nossas = acoes.filter((a) => a.status === 'ENABLED' && ehNossaAcao(a.name)).map((a) => ({
        id: a.id, nome: a.name, tipo: a.type, categoria: a.category, principal: a.primary, envioPorSistema: a.type === 'UPLOAD_CLICKS',
        janelaDias: a.janelaDias, contagem: a.contagem, contou: Math.round((contou.get(a.id) || 0) * 10) / 10,
        nomeAntigo: a.name !== NOME_TAG_UPFIY, comData: a.name !== NOME_TAG_UPFIY && /\s\d{4}-\d{2}-\d{2}$/.test(a.name),
      }));
      const outrasPrincipais = acoes.filter((a) => a.status === 'ENABLED' && a.category === 'PURCHASE' && a.primary && !ehNossaAcao(a.name)).length;

      const avisos: Aviso[] = [];
      if (!nossas.length) avisos.push({ nivel: 'atencao', texto: 'Esta conta ainda não tem a nossa tag.' });
      if (nossas.length > 1) avisos.push({ nivel: 'erro', texto: `${nossas.length} tags nossas na mesma conta (duplicada).` });
      if (nossas.some((n) => n.nomeAntigo && !n.comData)) avisos.push({ nivel: 'info', texto: 'Nome antigo: dá para renomear com um clique.' });
      if (nossas.some((n) => !n.envioPorSistema)) avisos.push({ nivel: 'atencao', texto: 'A tag não é do tipo "envio por sistema".' });
      if (nossas.some((n) => n.principal) && outrasPrincipais > 0) avisos.push({ nivel: 'erro', texto: 'Nossa tag e outra compra principal juntas: venda contada em dobro.' });
      if (base.recusadas > 0) avisos.push({ nivel: 'atencao', texto: `${base.recusadas} entrega(s) recusada(s) pelo Google no período.` });
      if (nossas.length && termos === false) avisos.push({ nivel: 'atencao', texto: 'Termos de dados do cliente não aceitos: a venda vai só pelo clique (sem e-mail e telefone). Aceite em Metas → Conversões → Configurações.' });

      return { ...base, tags: nossas, avisos, termos, erro: null as string | null };
    } catch (e) {
      return { ...base, tags: [] as any[], avisos: [] as Aviso[], termos: null as boolean | null, erro: e instanceof Error ? e.message : String(e) };
    }
  }));

  const comTag = linhas.filter((l) => l.tags.length > 0);
  linhas.sort((a, b) => (b.avisos.some((x) => x.nivel === 'erro') ? 1 : 0) - (a.avisos.some((x) => x.nivel === 'erro') ? 1 : 0) || a.conta.localeCompare(b.conta));
  const data = {
    periodo: { startDate, endDate, days },
    novoNome: NOME_TAG_UPFIY,
    contas: linhas,
    resumo: {
      contas: linhas.length,
      comTag: comTag.length,
      semTag: linhas.filter((l) => !l.erro && l.tags.length === 0).length,
      principais: comTag.filter((l) => l.tags.some((t: any) => t.principal)).length,
      nomeAntigo: comTag.filter((l) => l.tags.some((t: any) => t.nomeAntigo)).length,
      comAviso: linhas.filter((l) => l.avisos.length > 0).length,
      comErro: linhas.filter((l) => l.erro).length,
    },
  };
  cache.set(chave, { at: Date.now(), data });
  return NextResponse.json(data);
}
