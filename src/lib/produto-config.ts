// Configuração PRÓPRIA de cada produto (o "painel do produto"): quais alertas valem, para onde vão e o
// que aparece. Fica em kv_config, chave `PROD_CFG:<nome do produto>`, para o monitor da VPS ler a
// mesma coisa que a tela grava.

export type RegraAlerta = { on: boolean; valor: number };

/** Um webhook "criado" dentro do dash do produto (padrão UTMify: plataforma + nome). A URL é a da plataforma
 *  no Worker; o que a lista guarda é a intenção da pessoa — pra aparecer, ter status e poder ser removido. */
/** `chave`: segredo da URL por produto (/webhook/<plataforma>/<chave>), gerado no servidor ao salvar. */
export type WebhookProduto = { id: string; plataforma: string; nome: string; criadoEm: string; chave?: string };

/** UTMify "Valor da venda": Comissão (o que sobra para nós), Total (bruto), Líquido (comissão − imposto/taxa extra/custo do produto). */
export type ValorAviso = 'comissao' | 'total' | 'liquido' | 'esconder';
export const VALORES_AVISO: ValorAviso[] = ['comissao', 'total', 'liquido', 'esconder'];
export const ROTULO_VALOR: Record<Exclude<ValorAviso, 'esconder'>, string> = { comissao: 'Comissão', total: 'Total', liquido: 'Líquido' };

export type ConfigProduto = {
  /** Liga o recebimento e os alertas dos avisos de venda DESTE produto. */
  webhook: boolean;
  webhooks: WebhookProduto[];
  /** Só exibição (como na UTMify: descrição, fuso e moeda do dashboard). O câmbio das vendas continua automático. */
  exibicao: { descricao: string; fuso: string; moeda: string };
  /** Onde o aviso chega. */
  painel: boolean;
  whatsapp: boolean;
  /** Como o aviso de VENDA aparece (igual à tela de Notificações da UTMify). */
  notificacoes: {
    pendentes: boolean;   // avisar venda pendente (pix gerado, boleto)
    aprovadas: boolean;   // avisar venda aprovada
    valor: boolean;       // mostrar o valor (false = "Esconder"; fica igual a valor_tipo !== 'esconder')
    valor_tipo: ValorAviso; // qual valor mostrar (UTMify "Valor da venda")
    produto: boolean;     // mostrar o nome do DASHBOARD (rótulo do produto) — nome histórico do campo
    nome_produto: boolean; // mostrar o nome do produto como chega no webhook (UTMify "Nome do produto")
    campanha: boolean;    // mostrar a campanha
    relatorios: { h09: boolean; h12: boolean; h18: boolean; h23: boolean }; // resumo do dia em horários fixos
  };
  /** Entrega das campanhas de vídeo: parte do gasto que deve cair em canais (YouTube) e não em "outros".
   *  Regra 60/40: pelo menos 60% em canais. Usado na Inteligência de Canais do produto. */
  canais: { meta_pct: number };
  /** Custos que entram no lucro DESTE produto. */
  taxas: {
    imposto_pct: number;      // % sobre o faturamento
    taxa_extra_pct: number;   // % sobre o faturamento (coprodutor, afiliado…)
    custo_por_venda: number;  // R$ por venda (custo do produto / entrega)
  };
  /** Regras. `valor` tem a unidade escrita em REGRAS. */
  alertas: {
    venda_nova: RegraAlerta;
    cpa_acima: RegraAlerta;
    reembolso_acima: RegraAlerta;
    sem_venda: RegraAlerta;
    queda_vendas: RegraAlerta;
    webhook_parou: RegraAlerta;
  };
};

export const REGRAS: { id: keyof ConfigProduto['alertas']; titulo: string; ajuda: string; unidade: string; padrao: RegraAlerta }[] = [
  { id: 'venda_nova', titulo: 'Venda nova', ajuda: 'Um aviso a cada venda aprovada deste produto.', unidade: '', padrao: { on: false, valor: 0 } },
  { id: 'cpa_acima', titulo: 'CPA acima da meta', ajuda: 'Quando o CPA real passa da meta do produto por mais do que essa folga.', unidade: '% acima da meta', padrao: { on: true, valor: 30 } },
  { id: 'reembolso_acima', titulo: 'Reembolso alto', ajuda: 'Quando reembolso + chargeback passa dessa parte das vendas (últimos 7 dias).', unidade: '% das vendas', padrao: { on: true, valor: 15 } },
  { id: 'sem_venda', titulo: 'Sem venda', ajuda: 'Quando o produto está sem nenhuma venda há mais dias do que isso.', unidade: 'dias sem vender', padrao: { on: true, valor: 3 } },
  { id: 'queda_vendas', titulo: 'Queda de vendas', ajuda: 'Quando as vendas dos últimos 3 dias caem mais do que isso contra os 7 anteriores.', unidade: '% de queda', padrao: { on: false, valor: 40 } },
  { id: 'webhook_parou', titulo: 'Webhook parou', ajuda: 'Quando a plataforma de pagamento deixa de mandar avisos deste produto.', unidade: 'horas sem aviso', padrao: { on: true, valor: 24 } },
];

export const chaveConfig = (produto: string) => `PROD_CFG:${produto}`;

export function configPadrao(): ConfigProduto {
  const alertas = Object.fromEntries(REGRAS.map((r) => [r.id, { ...r.padrao }])) as ConfigProduto['alertas'];
  return {
    webhook: false, webhooks: [], painel: true, whatsapp: true, alertas,
    exibicao: { descricao: '', fuso: 'America/Sao_Paulo', moeda: 'BRL' },
    notificacoes: { pendentes: false, aprovadas: true, valor: true, valor_tipo: 'comissao', produto: false, nome_produto: false, campanha: false, relatorios: { h09: false, h12: false, h18: false, h23: false } },
    taxas: { imposto_pct: 0, taxa_extra_pct: 0, custo_por_venda: 0 },
    canais: { meta_pct: 60 },
  };
}

const num = (v: unknown, max: number, padrao: number) => { const n = Number(v); return Number.isFinite(n) && n >= 0 && n <= max ? n : padrao; };
const bool = (v: unknown, padrao: boolean) => (typeof v === 'boolean' ? v : padrao);

/** Junta o que está salvo com o padrão (regra nova aparece sozinha) e descarta lixo. */
export function normalizarConfig(bruto: unknown): ConfigProduto {
  const base = configPadrao();
  if (!bruto || typeof bruto !== 'object') return base;
  const b = bruto as Partial<ConfigProduto>;
  const cfg: ConfigProduto = {
    webhook: typeof b.webhook === 'boolean' ? b.webhook : base.webhook,
    webhooks: Array.isArray(b.webhooks)
      ? (b.webhooks as Partial<WebhookProduto>[]).filter((w) => w && typeof w === 'object' && typeof w.plataforma === 'string' && typeof w.nome === 'string')
          .slice(0, 50)
          .map((w) => ({
            id: String(w.id || `${w.plataforma}-${Date.now()}`), plataforma: String(w.plataforma).toLowerCase().slice(0, 40), nome: String(w.nome).slice(0, 80),
            criadoEm: typeof w.criadoEm === 'string' ? w.criadoEm : new Date().toISOString(),
            ...(typeof w.chave === 'string' && /^[a-f0-9]{16,64}$/.test(w.chave) ? { chave: w.chave } : {}),
          }))
      : [],
    exibicao: {
      descricao: typeof b.exibicao?.descricao === 'string' ? b.exibicao.descricao.slice(0, 200) : '',
      fuso: typeof b.exibicao?.fuso === 'string' && b.exibicao.fuso ? b.exibicao.fuso.slice(0, 60) : base.exibicao.fuso,
      moeda: typeof b.exibicao?.moeda === 'string' && /^[A-Z]{3}$/.test(b.exibicao.moeda) ? b.exibicao.moeda : base.exibicao.moeda,
    },
    painel: typeof b.painel === 'boolean' ? b.painel : base.painel,
    whatsapp: typeof b.whatsapp === 'boolean' ? b.whatsapp : base.whatsapp,
    alertas: base.alertas,
    notificacoes: base.notificacoes,
    taxas: base.taxas,
    canais: { meta_pct: num((b as any).canais?.meta_pct, 100, base.canais.meta_pct) },
  };
  const nt = (b as any).notificacoes, rp = nt?.relatorios;
  if (nt && typeof nt === 'object') {
    const d = base.notificacoes;
    const valor = bool(nt.valor, d.valor);
    // `valor` (chave liga/desliga antiga, ainda usada no Editar dashboard) manda quando os dois discordam.
    let valor_tipo: ValorAviso = VALORES_AVISO.includes(nt.valor_tipo) ? nt.valor_tipo : d.valor_tipo;
    if (!valor) valor_tipo = 'esconder';
    else if (valor_tipo === 'esconder') valor_tipo = 'comissao';
    cfg.notificacoes = {
      pendentes: bool(nt.pendentes, d.pendentes), aprovadas: bool(nt.aprovadas, d.aprovadas), valor, valor_tipo,
      produto: bool(nt.produto, d.produto), nome_produto: bool(nt.nome_produto, d.nome_produto), campanha: bool(nt.campanha, d.campanha),
      relatorios: { h09: bool(rp?.h09, false), h12: bool(rp?.h12, false), h18: bool(rp?.h18, false), h23: bool(rp?.h23, false) },
    };
  }
  const tx = (b as any).taxas;
  if (tx && typeof tx === 'object') {
    cfg.taxas = { imposto_pct: num(tx.imposto_pct, 100, 0), taxa_extra_pct: num(tx.taxa_extra_pct, 100, 0), custo_por_venda: num(tx.custo_por_venda, 1_000_000, 0) };
  }
  for (const r of REGRAS) {
    const v = (b.alertas as any)?.[r.id];
    if (v && typeof v === 'object') {
      const n = Number(v.valor);
      cfg.alertas[r.id] = { on: typeof v.on === 'boolean' ? v.on : r.padrao.on, valor: Number.isFinite(n) && n >= 0 && n <= 100000 ? n : r.padrao.valor };
    }
  }
  return cfg;
}

/** Valor que o aviso de venda mostra, na moeda da venda. `custo` = custo do produto por venda JÁ na moeda da venda.
 *  Pendente (pix gerado) ainda não tem comissão: usa o bruto. Comissão inválida (zero ou maior que o bruto) cai no bruto. */
export function valorDoAviso(bruto: number, comissao: number, tipo: ValorAviso, pendente: boolean, taxas: { imposto_pct: number; taxa_extra_pct: number }, custo = 0): number | null {
  if (tipo === 'esconder') return null;
  if (tipo === 'total') return bruto;
  const com = !pendente && comissao > 0 && comissao <= bruto ? comissao : bruto;
  if (tipo === 'comissao') return com;
  return Math.max(0, com - (bruto * (taxas.imposto_pct + taxas.taxa_extra_pct)) / 100 - custo);
}

/** Texto do aviso de venda (painel e prévia), no padrão UTMify: "Venda aprovada | Dashboard | Comissão: R$ 84,90". */
export function textoAviso(
  n: Pick<ConfigProduto['notificacoes'], 'produto' | 'nome_produto' | 'campanha' | 'valor_tipo'>,
  o: { evento: string; dashboard: string; produto: string; valor: string | null; campanha?: string | null },
): string {
  const partes = [o.evento];
  if (n.produto && o.dashboard) partes.push(o.dashboard);
  if (n.nome_produto && o.produto && o.produto !== o.dashboard) partes.push(o.produto);
  if (o.valor !== null && n.valor_tipo !== 'esconder') partes.push(`${ROTULO_VALOR[n.valor_tipo]}: ${o.valor}`);
  if (n.campanha && o.campanha) partes.push(`Campanha ${o.campanha}`);
  return partes.join(' | ');
}
