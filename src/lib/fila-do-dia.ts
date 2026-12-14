import { d1Query } from '@/lib/d1';
import { criarResolvedorDeProduto } from '@/lib/google-ads-d1';
import { listarProdutos } from '@/lib/produtos';

// FILA DO DIA: o que o gestor precisa FAZER hoje, em ordem de urgência. Só lê o D1 (cópias que o monitor mantém): não chama o Google.
// Cada item diz o que houve, quanto dinheiro está em jogo e leva ao lugar de resolver. Nada aqui muda campanha sozinho.
//
// Regras (tudo sobre os 3 últimos dias FECHADOS, hoje é parcial):
//   conta_caiu     conta suspensa/cancelada que gastou nos últimos 14 dias              → resgatar as campanhas em outra conta
//   sem_vender     campanha ativa que gastou ≥ R$ 150 e não converteu                    → pausar/revisar
//   campanha_ruim  campanha ativa com ≥ R$ 300 gastos e ROAS < 0,80                      → reduzir/revisar
//   reprovado      anúncio reprovado/limitado em campanha que gastou ≥ R$ 30             → corrigir o anúncio
//   escalar        ROAS ≥ 1,20, ≥ 5 conversões e o orçamento de ontem foi ≥ 90% usado   → subir o orçamento (~20%)
//   sem_produto    conta que gastou nos 7 dias mas não está ligada a nenhum produto       → ligar ao produto
//   conta_erro     conta ativa com erro registrado e gasto nos 7 dias                     → reconectar/verificar
// Nos itens de campanha vão junto as VENDAS REAIS dos mesmos 3 dias (webhook, utm_campaign = id da campanha, como no vigia)
// e o ROAS do Google: a tela Escala usa os dois para dizer escalar / segurar / cortar (src/lib/escala-sugestao.ts).
export type TipoFila = 'conta_caiu' | 'sem_vender' | 'campanha_ruim' | 'reprovado' | 'escalar' | 'sem_produto' | 'conta_erro' | 'conta_nova';
export type ItemFila = {
  id: string; tipo: TipoFila; prioridade: 1 | 2 | 3; titulo: string; detalhe: string;
  conta: string; campanha: string | null; produto: string | null; gestor: string | null; gestorId: number | null; gasto: number;
  acao: { rotulo: string; href: string; modal?: 'lancar'; customerId?: string };
  /** Só nos itens de campanha (sem_vender, campanha_ruim, escalar, reprovado). */
  customerId?: string; campaignId?: string | null;
  /** Vendas reais (front) e faturamento real (tudo, em R$) dos mesmos 3 dias; ROAS e conversões do Google. */
  vendasReais?: number; fatReal?: number; roasGoogle?: number | null; convGoogle?: number;
};
export type FilaResposta = { itens: ItemFila[]; contagem: Record<TipoFila, number>; gestores: { id: number; nome: string }[]; geradoEm: string };

const TIPOS: TipoFila[] = ['conta_caiu', 'sem_vender', 'campanha_ruim', 'reprovado', 'escalar', 'conta_nova', 'sem_produto', 'conta_erro'];
const MAX_POR_TIPO = 12;
const brl = (v: number) => 'R$ ' + Math.round(v).toLocaleString('pt-BR');
const roasTxt = (v: number) => v.toFixed(2).replace('.', ',') + 'x';
const GOOGLE = '/dashboard/geral/google';

export async function montarFila(opts: { produto?: string | null; gestor?: number | 'sem' | null } = {}): Promise<FilaResposta> {
  const d = (n: number) => new Date(Date.now() - 3 * 3600_000 - n * 86400_000).toISOString().slice(0, 10);
  const q = (sql: string, params: any[] = []) => d1Query(sql, params).catch(() => [] as any[]);
  const [{ produtoDe }, prods, contas, status, gastoConta, perf, metas, ontem, pol, kvg, gest, comCampanha, reais] = await Promise.all([
    criarResolvedorDeProduto(),
    listarProdutos(true),
    q('SELECT customer_id, label, gestor_id, products, last_error, conversion_action_id FROM google_ads_accounts WHERE refresh_token IS NOT NULL AND enabled = 1'),
    q('SELECT customer_id, account_status FROM ads_account_status'),
    q('SELECT customer_id, SUM(cost) AS c14, SUM(CASE WHEN date >= ? THEN cost ELSE 0 END) AS c7 FROM upfiy_campaign_daily WHERE date >= ? GROUP BY customer_id', [d(6), d(13)]),
    q('SELECT customer_id, campaign_id, SUM(cost) AS cost, SUM(conversions) AS conv, SUM(conv_value) AS val FROM upfiy_campaign_hourly WHERE date >= ? AND date <= ? GROUP BY customer_id, campaign_id', [d(3), d(1)]),
    q("SELECT customer_id, campaign_id, account_label, name, budget FROM upfiy_campaign_meta WHERE status = 'ENABLED'"),
    q('SELECT customer_id, campaign_id, SUM(cost) AS cost FROM upfiy_campaign_daily WHERE date = ? GROUP BY customer_id, campaign_id', [d(1)]),
    q("SELECT customer_id, account_label, campaign_id, campaign_name, kind, COUNT(*) AS n FROM ads_policy_events WHERE resolved_at IS NULL AND kind LIKE 'ad_%' AND severity IN ('high', 'critical') GROUP BY customer_id, campaign_id, kind"),
    q("SELECT key, value FROM kv_config WHERE key LIKE 'CAMP_GESTOR_%'"),
    q('SELECT id, nome FROM upfiy_gestores WHERE ativo = 1 ORDER BY nome'),
    q("SELECT DISTINCT customer_id FROM upfiy_campaign_meta WHERE status IN ('ENABLED', 'PAUSED')"),
    // Venda real por campanha nos mesmos 3 dias fechados (mesma ligação do vigia: utm_campaign = id da campanha; venda = só a principal).
    q(`SELECT utm_campaign AS camp, SUM(CASE WHEN COALESCE(purchase_type, 'front') = 'front' THEN 1 ELSE 0 END) AS n, COALESCE(SUM(__BRL__), 0) AS v
       FROM purchases WHERE event_name = 'purchase' AND COALESCE(utm_campaign, '') != '' AND datetime(created_at, '-3 hours') BETWEEN ? AND ?
       GROUP BY utm_campaign`, [`${d(3)} 00:00:00`, `${d(1)} 23:59:59`]),
  ]);

  const labelProd = new Map(prods.map((p) => [p.name, p.label || p.name]));
  const nomeGestor = new Map<number, string>(gest.map((g: any) => [Number(g.id), String(g.nome)]));
  const conta = new Map<string, any>(contas.map((c: any) => [String(c.customer_id), c]));
  const gestorDaCampanha = new Map<string, number>(kvg.map((r: any) => [String(r.key).slice('CAMP_GESTOR_'.length), Number(r.value)]));
  const gastoC = new Map<string, { c14: number; c7: number }>(gastoConta.map((r: any) => [String(r.customer_id), { c14: Number(r.c14) || 0, c7: Number(r.c7) || 0 }]));
  const perfC = new Map<string, { cost: number; conv: number; val: number }>(perf.map((r: any) => [`${r.customer_id}:${r.campaign_id}`, { cost: Number(r.cost) || 0, conv: Number(r.conv) || 0, val: Number(r.val) || 0 }]));
  const ontemC = new Map<string, number>(ontem.map((r: any) => [`${r.customer_id}:${r.campaign_id}`, Number(r.cost) || 0]));
  const meta = new Map<string, any>(metas.map((m: any) => [`${m.customer_id}:${m.campaign_id}`, m]));
  const realC = new Map<string, { n: number; v: number }>(reais.map((r: any) => [String(r.camp), { n: Number(r.n) || 0, v: Number(r.v) || 0 }]));
  const numeros = (customerId: string, campaignId: string, p?: { cost: number; conv: number; val: number }) => ({
    customerId, campaignId, vendasReais: realC.get(campaignId)?.n ?? 0, fatReal: realC.get(campaignId)?.v ?? 0,
    roasGoogle: p && p.cost > 0 ? p.val / p.cost : null, convGoogle: p?.conv ?? 0,
  });

  const gestorDe = (customerId: string, campaignId?: string | null) => {
    const daCampanha = campaignId ? gestorDaCampanha.get(String(campaignId)) : undefined;
    const daConta = conta.get(customerId)?.gestor_id != null ? Number(conta.get(customerId).gestor_id) : null;
    const gid: number | null = daCampanha ?? daConta;
    return { gestorId: gid, gestor: gid != null ? nomeGestor.get(gid) ?? null : null };
  };
  const base = (customerId: string, campaignId: string | null, label?: string) => {
    const prod = campaignId ? produtoDe(customerId, campaignId) : null;
    return { conta: String(conta.get(customerId)?.label || label || customerId), produto: prod ? labelProd.get(prod) || prod : null, ...gestorDe(customerId, campaignId) };
  };

  const itens: ItemFila[] = [];
  const ruim = new Set(['SUSPENDED', 'CANCELED', 'CLOSED']);

  // Conta caiu
  for (const s of status) {
    const id = String(s.customer_id);
    const g = gastoC.get(id);
    if (!ruim.has(String(s.account_status)) || !g || g.c14 < 50) continue;
    const ativas = metas.filter((m: any) => String(m.customer_id) === id).length;
    itens.push({ id: `conta_caiu:${id}`, tipo: 'conta_caiu', prioridade: 1, titulo: `Conta caiu: ${conta.get(id)?.label || s.label || id}`,
      detalhe: `${String(s.account_status).toLowerCase()} · gastou ${brl(g.c14)} nos últimos 14 dias${ativas ? ` · ${ativas} campanha(s) ainda marcada(s) como ativas` : ''}`,
      ...base(id, null, String(s.label || '')), campanha: null, gasto: g.c14, acao: { rotulo: 'Duplicar em outra conta', href: GOOGLE } });
  }

  // Por campanha ativa
  for (const m of metas) {
    const id = String(m.customer_id), cid = String(m.campaign_id), k = `${id}:${cid}`;
    if (ruim.has(String(status.find((s: any) => String(s.customer_id) === id)?.account_status))) continue; // conta caída já está na fila acima
    const p = perfC.get(k);
    if (!p) continue;
    const b = { ...base(id, cid, String(m.account_label || '')), ...numeros(id, cid, p) };
    const nome = String(m.name || cid);
    const roas = p.cost > 0 ? p.val / p.cost : 0;
    if (p.cost >= 150 && p.conv === 0) {
      itens.push({ id: `sem_vender:${k}`, tipo: 'sem_vender', prioridade: 1, titulo: `Gastando sem vender: ${nome}`,
        detalhe: `${brl(p.cost)} em 3 dias e nenhuma conversão`, ...b, campanha: nome, gasto: p.cost, acao: { rotulo: 'Revisar / pausar', href: GOOGLE } });
    } else if (p.cost >= 300 && roas < 0.8) {
      itens.push({ id: `campanha_ruim:${k}`, tipo: 'campanha_ruim', prioridade: 2, titulo: `ROAS baixo: ${nome}`,
        detalhe: `ROAS ${roasTxt(roas)} em 3 dias · gastou ${brl(p.cost)} · ${p.conv.toFixed(0)} conv`, ...b, campanha: nome, gasto: p.cost, acao: { rotulo: 'Reduzir / revisar', href: GOOGLE } });
    } else if (roas >= 1.2 && p.conv >= 5 && Number(m.budget) > 0 && (ontemC.get(k) || 0) >= Number(m.budget) * 0.9) {
      itens.push({ id: `escalar:${k}`, tipo: 'escalar', prioridade: 3, titulo: `Pode escalar: ${nome}`,
        detalhe: `ROAS ${roasTxt(roas)} · ${p.conv.toFixed(0)} conv em 3 dias · usou ${Math.round(((ontemC.get(k) || 0) / Number(m.budget)) * 100)}% do orçamento de ${brl(Number(m.budget))} ontem (o orçamento está limitando)`,
        ...b, campanha: nome, gasto: p.cost, acao: { rotulo: 'Subir orçamento ~20%', href: GOOGLE } });
    }
  }

  // Anúncios reprovados/limitados em campanha que gastou
  for (const r of pol) {
    const id = String(r.customer_id), cid = String(r.campaign_id || '');
    const p = perfC.get(`${id}:${cid}`);
    if (!p || p.cost < 30) continue;
    const reprovado = String(r.kind) === 'ad_disapproved';
    itens.push({ id: `reprovado:${id}:${cid}:${r.kind}`, tipo: 'reprovado', prioridade: reprovado ? 2 : 3,
      titulo: `${Number(r.n)} anúncio(s) ${reprovado ? 'reprovado(s)' : 'limitado(s)'}: ${r.campaign_name || cid}`,
      detalhe: `${brl(p.cost)} gastos em 3 dias nessa campanha`, ...base(id, cid, String(r.account_label || '')), ...numeros(id, cid, p), campanha: String(r.campaign_name || cid), gasto: p.cost,
      acao: { rotulo: 'Corrigir anúncio', href: GOOGLE } });
  }

  // Conta nova: ativa, conectada e sem nenhuma campanha ainda → pronta para lançar a campanha de maior sucesso de um produto.
  const temCampanha = new Set(comCampanha.map((r: any) => String(r.customer_id)));
  for (const c of contas) {
    const id = String(c.customer_id);
    const st = String(status.find((s: any) => String(s.customer_id) === id)?.account_status || '');
    if (st !== 'ENABLED' || temCampanha.has(id)) continue;
    const b = base(id, null);
    itens.push({ id: `conta_nova:${id}`, tipo: 'conta_nova', prioridade: 2, titulo: `Conta nova pronta: ${b.conta}`,
      detalhe: `ativa e sem nenhuma campanha ainda${c.conversion_action_id ? '' : ' · sem a TAG TrueTrack'} · dá para lançar a campanha de maior sucesso de um produto nela, em um clique`, ...b, campanha: null, gasto: 0,
      acao: { rotulo: 'Lançar campanha', href: GOOGLE, modal: 'lancar', customerId: id } });
  }

  // Conta ativa sem produto / com erro
  for (const c of contas) {
    const id = String(c.customer_id), g = gastoC.get(id);
    if (!g || g.c7 < 30 || ruim.has(String(status.find((s: any) => String(s.customer_id) === id)?.account_status))) continue;
    const b = base(id, null);
    // "Sem produto" = campanhas que GASTARAM e não resolvem para nenhum produto (nem pela campanha, nem pela etiqueta da conta).
    // Conta sem etiqueta mas com as campanhas ligadas uma a uma está certa e não entra aqui.
    let semProdutoGasto = 0, semProdutoN = 0;
    for (const [k, p] of perfC) {
      const [cust, camp] = k.split(':');
      if (cust !== id || p.cost <= 0 || produtoDe(cust, camp)) continue;
      semProdutoGasto += p.cost; semProdutoN++;
    }
    if (semProdutoGasto >= 30) itens.push({ id: `sem_produto:${id}`, tipo: 'sem_produto', prioridade: 3, titulo: `Gasto sem produto: ${b.conta}`,
      detalhe: `${semProdutoN} campanha(s) gastaram ${brl(semProdutoGasto)} em 3 dias sem estar ligadas a nenhum produto (o gasto não aparece no dash de nenhuma oferta)`, ...b, campanha: null, gasto: semProdutoGasto,
      acao: { rotulo: 'Ligar a um produto', href: '/dashboard/geral/integracoes?aba=produtos' } });
    if (c.last_error) itens.push({ id: `conta_erro:${id}`, tipo: 'conta_erro', prioridade: 3, titulo: `Erro na conta: ${b.conta}`,
      detalhe: String(c.last_error).slice(0, 140), ...b, campanha: null, gasto: g.c7, acao: { rotulo: 'Ver contas', href: '/dashboard/contas' } });
  }

  // Filtros (produto da oferta, gestor) e limite por tipo, o maior dinheiro em jogo primeiro
  const prodFiltro = opts.produto ? (labelProd.get(opts.produto) || opts.produto) : null;
  const filtrados = itens
    .filter((i) => !prodFiltro || i.produto === prodFiltro)
    .filter((i) => opts.gestor == null || (opts.gestor === 'sem' ? i.gestorId == null : i.gestorId === opts.gestor))
    .sort((a, b) => a.prioridade - b.prioridade || b.gasto - a.gasto);
  const visto: Record<string, number> = {};
  const contagem = Object.fromEntries(TIPOS.map((t) => [t, 0])) as Record<TipoFila, number>;
  const saida: ItemFila[] = [];
  for (const i of filtrados) {
    contagem[i.tipo]++;
    visto[i.tipo] = (visto[i.tipo] || 0) + 1;
    if (visto[i.tipo] <= MAX_POR_TIPO) saida.push(i);
  }
  return { itens: saida, contagem, gestores: gest.map((g: any) => ({ id: Number(g.id), nome: String(g.nome) })), geradoEm: new Date().toISOString() };
}
