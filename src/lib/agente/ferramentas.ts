/**
 * Ferramentas do agente geral. FERRAMENTAS_LEITURA: só leitura, nunca mudam nada. FERRAMENTAS_ACAO
 * (Etapa 2, 18/10): cada uma só MONTA UMA PRÉVIA (grava em upfiy_agente_planos) — nunca cria campanha
 * no Google. A criação de verdade só acontece em /api/agente/executar, depois do clique humano em
 * "Confirmar" na tela (gate igual ao de /api/products/ia/executar). O motor é o mesmo de sempre:
 * /api/products/duplicar-campanha, google-ads-copia.ts, mercados.ts — nada disso foi reescrito aqui.
 *
 * Plano: Segundo-Cerebro/Projects/TrueTrack/plano-agente-geral.md e handoff-fase2-agente-sobe-campanha.md.
 * Nunca devolve dado pessoal de cliente (e-mail, telefone, nome): só números, contas e campanhas.
 */
import { d1Query } from '../d1';
import { contasDoProduto, listarProdutos, type Produto } from '../produtos';
import { metricasCampanhas } from '../metricas-campanhas';
import { montarFila } from '../fila-do-dia';
import { contaEstaSuspensa } from '../google-ads-d1';
import { achaMercado } from '../mercados';

export type Contexto = { origem: string; cookie: string };
type Esquema = { type: 'object'; properties: Record<string, unknown>; required?: string[] };
export type Ferramenta = { nome: string; descricao: string; parametros: Esquema; acao?: boolean; rodar: (args: any, ctx: Contexto) => Promise<unknown> };

const SUSPENSA = new Set(['SUSPENDED', 'CANCELED', 'CLOSED']);
const MAX_DIAS = 90;
const MAX_CAMPANHAS = 60;

const dias = (v: unknown, padrao = 30) => Math.min(MAX_DIAS, Math.max(1, Math.floor(Number(v) || padrao)));
function pfDoNome(nome: string): string | null {
  const m = nome.match(/PF\s?-?(\d{2,4})/i);
  return m ? `PF${m[1]}` : null;
}
const lerTags = (v: unknown): string[] => { try { const l = JSON.parse(String(v || '[]')); return Array.isArray(l) ? l.map(String) : []; } catch { return []; } };

/** Acha o produto pelo nome interno ou pelo nome de exibição, sem diferenciar maiúscula. */
async function acharPorNome(nome: unknown): Promise<Produto | null> {
  const alvo = String(nome || '').trim().toLowerCase();
  if (!alvo) return null;
  const todos = await listarProdutos(true);
  return todos.find((p) => p.name.toLowerCase() === alvo || (p.label || '').toLowerCase() === alvo)
    || todos.find((p) => p.name.toLowerCase().includes(alvo) || (p.label || '').toLowerCase().includes(alvo))
    || null;
}
const naoAchei = (nome: unknown) => ({ erro: `Produto "${String(nome || '')}" não encontrado. Use listar_produtos para ver os nomes.` });

async function lerRota(ctx: Contexto, caminho: string) {
  const r = await fetch(`${ctx.origem}${caminho}`, { headers: { cookie: ctx.cookie }, cache: 'no-store', signal: AbortSignal.timeout(25_000) });
  if (!r.ok) throw new Error(`${caminho.split('?')[0]} respondeu ${r.status}`);
  return r.json();
}

/** PF mais usado nos nomes das campanhas de cada conta (o nome da conta nem sempre traz o PF). */
function pfMaisUsado(linhas: Record<string, unknown>[]): Map<string, string> {
  const contagem = new Map<string, Map<string, number>>();
  for (const l of linhas) {
    const pf = pfDoNome(String(l.name || ''));
    if (!pf) continue;
    const id = String(l.customer_id);
    const m = contagem.get(id) || new Map<string, number>();
    m.set(pf, (m.get(pf) || 0) + 1);
    contagem.set(id, m);
  }
  return new Map([...contagem].map(([id, m]) => [id, [...m].sort((a, b) => b[1] - a[1])[0][0]]));
}

/** Uma linha por conta do Google Ads com o que o agente precisa para decidir (sem e-mail de login). */
async function lerContas() {
  const [contas, camps, gastos, ligadasPorCampanha, nomesCamp] = await Promise.all([
    d1Query(`SELECT a.customer_id, a.label, a.products, a.enabled, a.conversion_action_id, a.last_error,
                    a.refresh_token IS NOT NULL AS conectada, s.account_status
             FROM google_ads_accounts a LEFT JOIN ads_account_status s ON s.customer_id = a.customer_id ORDER BY a.label`),
    d1Query(`SELECT customer_id, SUM(CASE WHEN status = 'ENABLED' THEN 1 ELSE 0 END) AS ativas,
                    SUM(CASE WHEN status = 'PAUSED' THEN 1 ELSE 0 END) AS pausadas
             FROM upfiy_campaign_meta GROUP BY customer_id`),
    d1Query("SELECT customer_id, SUM(cost) AS c FROM upfiy_campaign_daily WHERE date >= date('now', '-30 days') GROUP BY customer_id"),
    d1Query('SELECT DISTINCT customer_id FROM upfiy_campaign_settings WHERE product_name IS NOT NULL'),
    d1Query('SELECT customer_id, name FROM upfiy_campaign_meta'),
  ]);
  const pfCamp = pfMaisUsado(nomesCamp);
  const porConta = new Map(camps.map((c) => [String(c.customer_id), { ativas: Number(c.ativas) || 0, pausadas: Number(c.pausadas) || 0 }]));
  const gasto = new Map(gastos.map((g) => [String(g.customer_id), Math.round(Number(g.c) || 0)]));
  const comCampanhaLigada = new Set(ligadasPorCampanha.map((r) => String(r.customer_id)));
  return contas.map((r) => {
    const id = String(r.customer_id);
    const nome = String(r.label || id);
    const status = r.account_status ? String(r.account_status) : null;
    const c = porConta.get(id) || { ativas: 0, pausadas: 0 };
    return {
      customer_id: id, nome, pf: pfDoNome(nome), pf_nas_campanhas: pfCamp.get(id) || null, status, suspensa: !!status && SUSPENSA.has(status),
      conectada: Number(r.conectada) === 1, ligada_no_painel: Number(r.enabled) === 1,
      produtos: lerTags(r.products), tem_campanha_ligada_a_produto: comCampanhaLigada.has(id),
      campanhas_ativas: c.ativas, campanhas_pausadas: c.pausadas, gasto_30d_brl: gasto.get(id) || 0,
      tem_conversao_truetrack: !!r.conversion_action_id, ...(r.last_error ? { erro: String(r.last_error).slice(0, 120) } : {}),
    };
  });
}

const listarProdutosF: Ferramenta = {
  nome: 'listar_produtos',
  descricao: 'Lista os produtos (dashs) do TrueTrack: nome, tipo, meta de CPA, checkouts e domínios rastreados.',
  parametros: { type: 'object', properties: { incluir_inativos: { type: 'boolean' } } },
  rodar: async (a) => (await listarProdutos(!!a?.incluir_inativos)).map((p) => ({
    nome: p.name, exibicao: p.label, tipo: p.kind, ativo: p.active, meta_cpa: p.cpaTarget,
    checkouts: p.tokens.filter((t) => t.type === 'checkout').length,
    dominios: p.tokens.filter((t) => t.type === 'domain').map((t) => t.token),
  })),
};

const resumoProduto: Ferramenta = {
  nome: 'resumo_produto',
  descricao: 'Resultado REAL de um produto no período: vendas, receita, gasto, lucro, CPA, ROAS, reembolso, funil e avisos, com o período anterior para comparar.',
  parametros: { type: 'object', properties: { produto: { type: 'string', description: 'nome do produto' }, dias: { type: 'number', description: '1 a 90; padrão 30' } }, required: ['produto'] },
  rodar: async (a, ctx) => {
    const p = await acharPorNome(a?.produto);
    if (!p) return naoAchei(a?.produto);
    const j: any = await lerRota(ctx, `/api/products/painel?days=${dias(a?.dias)}&product_id=${encodeURIComponent(p.name)}`);
    return { produto: p.label || p.name, periodo: j?.periodo, resumo: j?.resumo, funil: j?.funil, avisos: j?.avisos };
  },
};

const campanhas: Ferramenta = {
  nome: 'campanhas',
  descricao: 'Campanhas do Google Ads com gasto e venda REAL: status, orçamento, meta, gasto, vendas, CPA, ROAS, lucro, CTR e veredito do painel. Filtra por produto (opcional).',
  parametros: { type: 'object', properties: { produto: { type: 'string' }, dias: { type: 'number', description: '1 a 90; padrão 30' }, so_ativas: { type: 'boolean' } } },
  rodar: async (a) => {
    const sp = new URLSearchParams({ days: String(dias(a?.dias)) });
    if (a?.produto) {
      const p = await acharPorNome(a.produto);
      if (!p) return naoAchei(a.produto);
      sp.set('product_id', p.name);
    }
    const r: any = await metricasCampanhas(sp, 30);
    const lista = (r.campaigns as any[]).filter((c) => !a?.so_ativas || c.status === 'ENABLED');
    return {
      periodo: r.period, total: lista.length, mostrando: Math.min(lista.length, MAX_CAMPANHAS),
      campanhas: lista.slice(0, MAX_CAMPANHAS).map((c) => ({
        id: c.id, nome: c.name, conta: c.account_name, tipo: c.campaign_type, status: c.status, orcamento_dia: c.daily_budget, meta_cpa: c.cpa_target,
        gasto: c.spend, vendas: c.sales, receita: c.revenue, cpa: c.cpa, roas: c.roas, lucro: c.profit, ctr: c.ctr, cpc: c.cpc,
        veredito: c.veredito, motivo: c.porque, conta_suspensa: c.account_suspended, limitada_pelo_orcamento: c.limited_by_budget,
      })),
    };
  },
};

const contasGoogle: Ferramenta = {
  nome: 'contas_google',
  descricao: 'Contas do Google Ads: PF (do nome da conta e do nome das campanhas), status, produtos ligados, campanhas ativas e pausadas, gasto em 30 dias e se tem a conversão TrueTrack. Por padrão lista só as NÃO suspensas e conta as suspensas; use so_suspensas para listá-las. Filtra por produto (opcional).',
  parametros: { type: 'object', properties: { produto: { type: 'string' }, so_suspensas: { type: 'boolean' }, so_ativas: { type: 'boolean' } } },
  rodar: async (a) => {
    let lista = await lerContas();
    if (a?.produto) {
      const p = await acharPorNome(a.produto);
      if (!p) return naoAchei(a.produto);
      const ligadas = await contasDoProduto(p.name);
      lista = lista.filter((c) => ligadas.has(c.customer_id));
    }
    const suspensas = lista.filter((c) => c.suspensa);
    if (a?.so_suspensas) {
      return { total: suspensas.length, contas: suspensas.map((c) => ({ customer_id: c.customer_id, nome: c.nome, pf: c.pf || c.pf_nas_campanhas, status: c.status, produtos: c.produtos, gasto_30d_brl: c.gasto_30d_brl })) };
    }
    const vivas = lista.filter((c) => !c.suspensa && (!a?.so_ativas || c.status === 'ENABLED'));
    return { total: vivas.length, suspensas_fora_da_lista: suspensas.length, contas: vivas };
  },
};

const contasLivres: Ferramenta = {
  nome: 'contas_livres',
  descricao: 'Contas disponíveis para subir campanha de um produto. Devolve 2 listas, nesta ordem de preferência: (1) ligadas ao dash do produto e sem campanha rodando; (2) sem nada (sem produto e sem nenhuma campanha). Só contas conectadas, ligadas no painel e com status ATIVA (nunca suspensa).',
  parametros: { type: 'object', properties: { produto: { type: 'string' } }, required: ['produto'] },
  rodar: async (a) => {
    const p = await acharPorNome(a?.produto);
    if (!p) return naoAchei(a?.produto);
    const [todas, ligadas] = await Promise.all([lerContas(), contasDoProduto(p.name)]);
    const prontas = todas.filter((c) => c.conectada && c.ligada_no_painel && c.status === 'ENABLED' && c.campanhas_ativas === 0);
    const resumir = (c: (typeof todas)[number]) => ({ customer_id: c.customer_id, nome: c.nome, pf: c.pf, pf_nas_campanhas: c.pf_nas_campanhas, campanhas_pausadas: c.campanhas_pausadas, tem_conversao_truetrack: c.tem_conversao_truetrack });
    return {
      produto: p.label || p.name,
      ligadas_ao_produto_sem_campanha_rodando: prontas.filter((c) => ligadas.has(c.customer_id)).map(resumir),
      sem_nada: prontas.filter((c) => !ligadas.has(c.customer_id) && !c.produtos.length && !c.tem_campanha_ligada_a_produto && c.campanhas_pausadas === 0).map(resumir),
      sem_status_conhecido: todas.filter((c) => c.conectada && c.ligada_no_painel && !c.status).length,
    };
  },
};

const filaDoDia: Ferramenta = {
  nome: 'fila_do_dia',
  descricao: 'Fila de tarefas do dia que o painel monta: conta que caiu, campanha sem vender, campanha ruim, anúncio reprovado, campanha para escalar, conta nova pronta, conta sem produto, conta com erro.',
  parametros: { type: 'object', properties: { produto: { type: 'string' } } },
  rodar: async (a) => {
    let nome: string | null = null;
    if (a?.produto) {
      const p = await acharPorNome(a.produto);
      if (!p) return naoAchei(a.produto);
      nome = p.name;
    }
    const f = await montarFila({ produto: nome });
    return { contagem: f.contagem, itens: f.itens.map((i) => ({ tipo: i.tipo, prioridade: i.prioridade, titulo: i.titulo, detalhe: i.detalhe, conta: i.conta, campanha: i.campanha, produto: i.produto, gasto: Math.round(i.gasto) })) };
  },
};

export const FERRAMENTAS_LEITURA: Ferramenta[] = [listarProdutosF, resumoProduto, campanhas, contasGoogle, contasLivres, filaDoDia];

// ───────────────────────── FERRAMENTAS_ACAO (Etapa 2) ─────────────────────────
// Cada uma só monta a prévia e grava em upfiy_agente_planos. Quem cria de verdade é
// /api/agente/executar, só depois do clique em "Confirmar" — nunca a IA sozinha.
const MAX_ITENS_POR_PLANO = 8; // trava pelo tempo de resposta da rota (validar + criar por item, com pausa)
type CriativoIn = { link?: unknown; nome?: unknown };
type ItemIn = { customer_id?: unknown; nome?: unknown; criativos?: unknown; url_final?: unknown };
type ModoAcao = 'padrao' | 'teste_qualificacao' | 'validacao';
const LIMITE_CRIATIVOS: Record<ModoAcao, number> = { padrao: 1, validacao: 2, teste_qualificacao: 20 };

async function lerRotaPost(ctx: Contexto, caminho: string, corpo: unknown): Promise<any> {
  const r = await fetch(`${ctx.origem}${caminho}`, {
    method: 'POST', headers: { 'content-type': 'application/json', cookie: ctx.cookie },
    body: JSON.stringify(corpo), cache: 'no-store', signal: AbortSignal.timeout(60_000),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(String(j?.error || `${caminho.split('?')[0]} respondeu ${r.status}`));
  return j;
}

/** Conta pronta para receber campanha nova: conectada, ligada no painel, não suspensa. TAG faltando não bloqueia, só avisa. */
async function contaPronta(customerId: string): Promise<{ ok: boolean; label: string; aviso?: string }> {
  const linha = (await d1Query(
    'SELECT label, conversion_action_id, (refresh_token IS NOT NULL) AS conectada, enabled FROM google_ads_accounts WHERE customer_id = ?',
    [customerId]
  ))[0];
  const label = String(linha?.label || customerId);
  if (!linha || Number(linha.conectada) !== 1) return { ok: false, label, aviso: 'conta não conectada' };
  if (Number(linha.enabled) !== 1) return { ok: false, label, aviso: 'conta desligada no painel' };
  if (await contaEstaSuspensa(customerId).catch(() => true)) return { ok: false, label, aviso: 'conta SUSPENSA — nunca subir aqui' };
  if (!linha.conversion_action_id) return { ok: true, label, aviso: 'sem TAG TrueTrack nesta conta — a venda não vai contar no Google até criar a TAG' };
  return { ok: true, label };
}

async function gravarPlano(payload: unknown): Promise<number> {
  await d1Query(`CREATE TABLE IF NOT EXISTS upfiy_agente_planos (
    id INTEGER PRIMARY KEY AUTOINCREMENT, created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    status TEXT NOT NULL DEFAULT 'pendente', payload TEXT NOT NULL, resultado TEXT)`);
  const r = await d1Query('INSERT INTO upfiy_agente_planos (payload) VALUES (?) RETURNING id', [JSON.stringify(payload)]);
  return Number(r[0]?.id);
}

/** Monta a prévia de um lote (padrão, teste de qualificação ou validação) — nunca cria nada no Google. */
async function montarPreviaLote(ctx: Contexto, modo: ModoAcao, a: any) {
  const p = await acharPorNome(a?.produto);
  if (!p) return naoAchei(a?.produto);
  const customerIdModelo = String(a?.customer_id_modelo || '').replace(/\D/g, '');
  const campaignIdModelo = String(a?.campaign_id_modelo || '').replace(/\D/g, '');
  if (!customerIdModelo || !campaignIdModelo) return { erro: 'Informe customer_id_modelo e campaign_id_modelo da campanha campeã (veja a ferramenta campanhas).' };
  if (a?.mercado && !achaMercado(a.mercado)) return { erro: `Mercado "${a.mercado}" não existe. Use o código de 2 letras (BR, US, FR…).` };
  const itensIn: ItemIn[] = Array.isArray(a?.itens) ? a.itens : [];
  if (!itensIn.length) return { erro: 'Informe ao menos 1 item (conta de destino + criativo(s)).' };
  if (itensIn.length > MAX_ITENS_POR_PLANO) return { erro: `No máximo ${MAX_ITENS_POR_PLANO} contas por prévia — peça o restante numa segunda chamada.` };
  const limite = LIMITE_CRIATIVOS[modo];

  const itens = await Promise.all(itensIn.map(async (raw) => {
    const customerId = String(raw?.customer_id || '').replace(/\D/g, '');
    const nome = String(raw?.nome || '').trim();
    const urlFinal = String(raw?.url_final || '').trim(); // domínio/página — o gestor escolhe, não a IA
    const criativosIn: CriativoIn[] = Array.isArray(raw?.criativos) ? raw.criativos : [];
    const criativosOk = criativosIn.filter((c) => typeof c?.link === 'string' && c.link.trim());
    if (!customerId || nome.length < 4 || !criativosOk.length) {
      return { customer_id: customerId, conta: customerId, nome, qtd_criativos: criativosOk.length, pronto: false, aviso: 'item incompleto: falta conta, nome (mín. 4 letras) ou criativo' };
    }
    if (criativosOk.length > limite) {
      return { customer_id: customerId, conta: customerId, nome, qtd_criativos: criativosOk.length, pronto: false, aviso: `no máximo ${limite} criativo(s) por conta nesse tipo de subida` };
    }
    const estado = await contaPronta(customerId);
    return { customer_id: customerId, conta: estado.label, nome, qtd_criativos: criativosOk.length, pronto: estado.ok, aviso: estado.aviso, url_final: urlFinal || undefined, _criativos: estado.ok ? criativosOk.map((c) => `${String(c.link).trim()}|${String(c.nome || '').trim()}`) : undefined };
  }));

  let estrutura: any = null;
  try {
    estrutura = await lerRotaPost(ctx, '/api/products/duplicar-campanha', { product: p.name, customer_id: customerIdModelo, campaign_id: campaignIdModelo, previa: true, mercado: a?.mercado || undefined });
  } catch (e) {
    return { erro: `Não consegui ler a campanha modelo: ${(e as Error).message}` };
  }

  const prontos = itens.filter((i) => i.pronto && i._criativos);
  let planoId: number | null = null;
  if (prontos.length) {
    planoId = await gravarPlano({
      produto: p.name, modo, customer_id_modelo: customerIdModelo, campaign_id_modelo: campaignIdModelo,
      mercado: a?.mercado ? String(a.mercado) : null, orcamento: a?.orcamento > 0 ? Number(a.orcamento) : null,
      itens: prontos.map((i) => ({ customer_id: i.customer_id, nome: i.nome, criativos: i._criativos, url_final: i.url_final })),
    });
  }

  return {
    plano_id: planoId, produto: p.label || p.name, tipo: modo,
    campanha_modelo: { conta: customerIdModelo, campanha: campaignIdModelo, orcamento_dia_original: estrutura?.orcamento ?? null },
    mercado: a?.mercado || 'o mesmo da campanha modelo', orcamento_por_dia: a?.orcamento > 0 ? Number(a.orcamento) : 'o mesmo da campanha modelo',
    itens: itens.map(({ _criativos, ...resto }) => resto),
    avisos_da_campanha_modelo: estrutura?.avisos || [],
    pronto_para_subir: prontos.length, bloqueados: itens.length - prontos.length,
    proximo_passo: planoId
      ? 'Mostre esta prévia em tabela (conta, campanha, criativo) e peça o "sim" explícito do gestor. Isto NÃO criou nada — só o clique em "Confirmar" na tela sobe de verdade.'
      : 'Nenhum item ficou pronto para subir — explique o motivo de cada bloqueio e não insista sem corrigir.',
  };
}

const subirCampanhaPadrao: Ferramenta = {
  nome: 'subir_campanha_padrao', acao: true,
  descricao: 'Monta a PRÉVIA de uma subida PADRÃO (1-1-1: 1 campanha, 1 criativo campeão, por conta). NÃO cria nada — só prepara o plano; a criação de verdade espera o "sim" do gestor e o clique em Confirmar na tela. A campanha_modelo precisa ter EXATAMENTE 1 vídeo.',
  parametros: {
    type: 'object',
    properties: {
      produto: { type: 'string', description: 'nome do produto/dash' },
      customer_id_modelo: { type: 'string', description: 'conta (customer_id) onde está a campanha campeã' },
      campaign_id_modelo: { type: 'string', description: 'id da campanha campeã — precisa ter exatamente 1 vídeo' },
      mercado: { type: 'string', description: 'código de 2 letras (BR, US, FR…); vazio = mesmo mercado da modelo' },
      orcamento: { type: 'number', description: 'R$/dia para cada campanha nova; vazio = o mesmo da campanha modelo' },
      itens: {
        type: 'array', description: 'uma entrada por conta de destino, 1 criativo campeão cada',
        items: { type: 'object', properties: {
          customer_id: { type: 'string' }, nome: { type: 'string', description: 'nome exato da campanha: PFXXX - OFERTA - CRIATIVO | DD.MM.AAAA MAX (ou CPA)' },
          url_final: { type: 'string', description: 'página de destino/domínio pra essa conta — o gestor escolhe; vazio = mantém a da campanha modelo' },
          criativos: { type: 'array', minItems: 1, maxItems: 1, items: { type: 'object', properties: { link: { type: 'string' }, nome: { type: 'string' } }, required: ['link'] } },
        }, required: ['customer_id', 'nome', 'criativos'] },
      },
    },
    required: ['produto', 'customer_id_modelo', 'campaign_id_modelo', 'itens'],
  },
  rodar: async (a, ctx) => montarPreviaLote(ctx, 'padrao', a),
};

const subirCampanhaTesteQualificacao: Ferramenta = {
  nome: 'subir_campanha_teste_qualificacao', acao: true,
  descricao: 'Monta a PRÉVIA de um TESTE DE QUALIFICAÇÃO (lote de criativos novos dividido entre contas/campanhas). NÃO cria nada — só prepara o plano; a criação de verdade espera o "sim" do gestor e o clique em Confirmar na tela.',
  parametros: {
    type: 'object',
    properties: {
      produto: { type: 'string', description: 'nome do produto/dash' },
      customer_id_modelo: { type: 'string', description: 'conta (customer_id) com a campanha modelo (estrutura a repetir)' },
      campaign_id_modelo: { type: 'string', description: 'id da campanha modelo' },
      mercado: { type: 'string', description: 'código de 2 letras (BR, US, FR…); vazio = mesmo mercado da modelo' },
      orcamento: { type: 'number', description: 'R$/dia para cada campanha nova; vazio = o mesmo da campanha modelo' },
      itens: {
        type: 'array', description: 'uma entrada por conta de destino, com o lote de criativos dela (já dividido e confirmado na conversa)',
        items: { type: 'object', properties: {
          customer_id: { type: 'string' }, nome: { type: 'string', description: 'nome exato: PFXXX TESTE QUALIFICAÇÃO DD.MM.AA (ou "#2", "#3" se mais de uma na mesma conta)' },
          url_final: { type: 'string', description: 'página de destino/domínio pra essa conta — o gestor escolhe; vazio = mantém a da campanha modelo' },
          criativos: { type: 'array', minItems: 1, maxItems: 20, items: { type: 'object', properties: { link: { type: 'string' }, nome: { type: 'string' } }, required: ['link'] } },
        }, required: ['customer_id', 'nome', 'criativos'] },
      },
    },
    required: ['produto', 'customer_id_modelo', 'campaign_id_modelo', 'itens'],
  },
  rodar: async (a, ctx) => montarPreviaLote(ctx, 'teste_qualificacao', a),
};

const subirCampanhaValidacao: Ferramenta = {
  nome: 'subir_campanha_validacao', acao: true,
  descricao: 'Monta a PRÉVIA de uma VALIDAÇÃO (isola 1 ou 2 criativos suspeitos por conta, pra achar qual derruba a conta). NÃO cria nada — só prepara o plano; a criação de verdade espera o "sim" do gestor e o clique em Confirmar na tela.',
  parametros: {
    type: 'object',
    properties: {
      produto: { type: 'string', description: 'nome do produto/dash' },
      customer_id_modelo: { type: 'string', description: 'conta (customer_id) com a campanha modelo (estrutura a repetir)' },
      campaign_id_modelo: { type: 'string', description: 'id da campanha modelo' },
      mercado: { type: 'string', description: 'código de 2 letras (BR, US, FR…); vazio = mesmo mercado da modelo' },
      orcamento: { type: 'number', description: 'R$/dia para cada campanha nova; vazio = o mesmo da campanha modelo' },
      itens: {
        type: 'array', description: 'uma entrada por conta de destino, 1 ou 2 criativos suspeitos cada — nunca misturar criativos diferentes na mesma conta',
        items: { type: 'object', properties: {
          customer_id: { type: 'string' }, nome: { type: 'string', description: 'nome exato da campanha, deixando claro que é validação' },
          url_final: { type: 'string', description: 'página de destino/domínio pra essa conta — o gestor escolhe; vazio = mantém a da campanha modelo' },
          criativos: { type: 'array', minItems: 1, maxItems: 2, items: { type: 'object', properties: { link: { type: 'string' }, nome: { type: 'string' } }, required: ['link'] } },
        }, required: ['customer_id', 'nome', 'criativos'] },
      },
    },
    required: ['produto', 'customer_id_modelo', 'campaign_id_modelo', 'itens'],
  },
  rodar: async (a, ctx) => montarPreviaLote(ctx, 'validacao', a),
};

export const FERRAMENTAS_ACAO: Ferramenta[] = [subirCampanhaPadrao, subirCampanhaTesteQualificacao, subirCampanhaValidacao];
