// CONTROLE DE CONTAS — tipos e textos da tela /dashboard/geral/contas-controle, num lugar só:
// as rotas (/api/geral/contas-controle e .../detalhe) e a tela leem daqui.
// Arquivo sem dependência de servidor nem de navegador: pode ser importado dos dois lados.
import type { GrupoDeContas, PapelDaConta } from './hierarquia-contas';

export type Situacao = 'ativa' | 'suspensa' | 'cancelada' | 'sem_login' | 'desativada' | 'nunca_lida';

/** Uma linha da lista. Tudo vem do banco (o que o monitor da VPS gravou): a lista não consulta o Google. */
export type ContaControle = {
  id: number;
  customerId: string;
  /** 123-456-7890 */
  numero: string;
  nome: string;
  situacao: Situacao;
  /** O que o Google respondeu na última leitura (ENABLED, SUSPENDED, CANCELED, CLOSED) ou null se nunca foi lida. */
  statusGoogle: string | null;
  comLogin: boolean;
  /** Desligada no painel (enabled = 0): o monitor não lê. */
  desativada: boolean;
  email: string | null;
  /** Projeto OAuth por onde a conta conectou: 1 (antigo) ou 2. */
  oauth: 1 | 2;
  /** Conta administradora (MCC) usada no acesso, quando há. */
  mcc: string | null;
  gastoHoje: number;
  gasto7: number;
  gasto30: number;
  gastoTotal: number;
  /** Primeiro e último dia com gasto (AAAA-MM-DD, dia da conta). */
  primeiroGasto: string | null;
  ultimoGasto: string | null;
  campAtivas: number;
  campTotal: number;
  /** Quando entrou no painel (ISO, UTC). */
  criadaEm: string | null;
  /** Quando o monitor viu a conta cair (ISO, UTC). Null se não caiu. */
  caiuEm: string | null;
  /** A conta já entrou no painel caída: o dia real da queda não é conhecido (caiuEm é o dia em que foi vista). */
  caidaAoConectar: boolean;
  motivoQueda: string | null;
  /** Dias entre o primeiro gasto e a queda. Com `durouAprox`, vai só até o último dia com gasto. */
  durouDias: number | null;
  durouAprox: boolean;
  /** Última leitura do monitor (ISO, UTC): a mais nova entre a checagem completa e a leitura rápida. */
  lidaEm: string | null;
  leituraAtrasada: boolean;
  produtos: string[];
  gestor: string | null;
  temTag: boolean;
  /** Tag nativa de compra + META COMPRA (leitura guardada em upfiy_tag_nativa; null = ainda não conferida). */
  temTagNativa: boolean | null;
  /** Vendas enviadas ao Google em 30 dias (conversions_log). */
  enviadas30: number;
  ultimoEnvio: string | null;
  risco: { nota: number; nivel: string; motivos: string[] } | null;
  reprovados: number;
  limitados: number;
  erro: string | null;
  /** Em espera até (ISO, UTC): o Google recusou a leitura e o monitor deu um tempo. */
  esperaAte: string | null;
  /** Problemas em aberto, já em texto curto. */
  problemas: { texto: string; dica?: string; grave?: boolean }[];
  /** Conta principal e subcontas: de qual grupo ela é (regra em lib/hierarquia-contas.ts). */
  papel: PapelDaConta;
};

export type ResumoContas = {
  total: number;
  ativas: number;
  suspensas: number;
  semLogin: number;
  nuncaLidas: number;
  desativadas: number;
  gastandoHoje: number;
  gastoHoje: number;
  gasto30: number;
  /** Quedas vistas nos últimos 7 dias (sem contar as que já entraram caídas). */
  cairam7: number;
  /** Contas conectadas nos últimos 7 dias já caídas. */
  entraramCaidas7: number;
  comProblema: number;
  /** Grupos (login com mais de uma conta, ou administradora), contas dentro deles e contas avulsas. */
  principais: number;
  emGrupo: number;
  avulsas: number;
};

export type ListaContas = { agora: string; hoje: string; resumo: ResumoContas; contas: ContaControle[]; grupos: GrupoDeContas[] };

/** O que o banco guarda de UMA conta (painel lateral, antes de ler o Google). */
export type DetalheBanco = {
  customerId: string;
  /** Gasto dos últimos 14 dias, do mais antigo ao mais novo. */
  dias: { data: string; gasto: number }[];
  campanhas: {
    id: string; nome: string; situacao: string; situacaoPrincipal: string | null; canal: string | null; lance: string | null;
    orcamentoDia: number | null; gastoHoje: number; gasto30: number; gastoTotal: number;
  }[];
  ocorrencias: {
    tipo: string; grave: boolean; rotulo: string | null; campanha: string | null; dominio: string | null;
    desde: string | null; resolvidaEm: string | null; antes: string[];
  }[];
};

/** Um bloco da leitura ao vivo: veio, ou o Google não informou (com o motivo). */
export type Bloco<T> = { ok: true; dados: T } | { ok: false; erro: string };

/** Leitura AO VIVO de uma conta no Google Ads (8 consultas, guardada por 10 min). */
export type DetalheGoogle = {
  customerId: string;
  lidoEm: string;
  consultas: number;
  conta: {
    nome: string; moeda: string; fuso: string; situacao: string; teste: boolean; administradora: boolean;
    marcacaoAutomatica: boolean; notaOtimizacao: number | null;
    rastreamento: string | null; idRastreamento: string | null; aceitouTermosDeDados: boolean; conversoesOtimizadasLeads: boolean;
    /** Motivos de o Google não liberar "pagar por conversão" nesta conta. */
    inelegivel: string[];
    modeloDeUrl: string | null; sufixoDeUrl: string | null;
  };
  faturamento: Bloco<{ situacao: string; contaDePagamentos: string | null; nomeDaConta: string | null; perfil: string | null; nomeDoPerfil: string | null; desde: string | null; ate: string | null }[]>;
  orcamentoDaConta: Bloco<{ situacao: string; semLimite: boolean; limite: number | null; servido: number; ajustes: number; desde: string | null; ate: string | null }[]>;
  conversoes: Bloco<{ id: string; nome: string; tipo: string; categoria: string; situacao: string; principal: boolean; contagem: string | null; janelaDias: number | null; nossa: boolean; noPadrao: boolean; usadaPeloPainel: boolean }[]>;
  campanhas: Bloco<{ id: string; nome: string; situacao: string; situacaoPrincipal: string | null; motivos: string[]; canal: string | null; lance: string | null; orcamentoDia: number | null; gastoHoje: number; impressoes: number; cliques: number; conversoes: number }[]>;
  reprovados: Bloco<{ id: string; nome: string | null; tipo: string | null; aprovacao: string; campanha: string | null; grupo: string | null; motivos: string[] }[]>;
  alteracoes: Bloco<{ quando: string; quem: string | null; por: string | null; oQue: string; operacao: string; campos: string[]; campanha: string | null }[]>;
  acessos: Bloco<{ email: string | null; papel: string; desde: string | null }[]>;
};

// ── textos ────────────────────────────────────────────────────────────────────

export const SITUACAO: Record<Situacao, { rotulo: string; plural: string; cor: string }> = {
  ativa: { rotulo: 'Ativa', plural: 'Ativas', cor: 'bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-400/30' },
  suspensa: { rotulo: 'Suspensa', plural: 'Suspensas', cor: 'bg-red-500/15 text-red-300 ring-1 ring-red-400/30' },
  cancelada: { rotulo: 'Encerrada', plural: 'Encerradas', cor: 'bg-red-500/10 text-red-300/80 ring-1 ring-red-400/20' },
  sem_login: { rotulo: 'Sem login', plural: 'Sem login', cor: 'bg-amber-500/15 text-amber-300 ring-1 ring-amber-400/30' },
  desativada: { rotulo: 'Desativada', plural: 'Desativadas', cor: 'bg-white/5 text-zinc-400 ring-1 ring-white/10' },
  nunca_lida: { rotulo: 'Nunca lida', plural: 'Nunca lidas', cor: 'bg-sky-500/15 text-sky-300 ring-1 ring-sky-400/30' },
};

/** Conta caída no Google (suspensa, cancelada ou encerrada). */
export const caida = (s: Situacao) => s === 'suspensa' || s === 'cancelada';

// ── ordem e agrupamento da lista ──────────────────────────────────────────────
// Funções puras (a tela só desenha o que sai daqui), para o agrupamento poder ser conferido por script.

export type OrdemContas = 'hoje' | 'd30' | 'total' | 'situacao' | 'novas' | 'queda';
export const PESO_SITUACAO: Record<Situacao, number> = { ativa: 0, nunca_lida: 1, sem_login: 2, desativada: 3, suspensa: 4, cancelada: 5 };
type Ordenavel = Pick<ContaControle, 'nome' | 'situacao' | 'gastoHoje' | 'gasto30' | 'gastoTotal' | 'criadaEm' | 'caiuEm'>;

/** Ordena contas (ou grupos, que têm os mesmos campos somados). */
export function ordenarContas<T extends Ordenavel>(itens: T[], ordem: OrdemContas): T[] {
  const gasto = (a: T, b: T) => b.gastoHoje - a.gastoHoje || b.gasto30 - a.gasto30 || b.gastoTotal - a.gastoTotal;
  const por: Record<OrdemContas, (a: T, b: T) => number> = {
    hoje: (a, b) => gasto(a, b) || PESO_SITUACAO[a.situacao] - PESO_SITUACAO[b.situacao],
    d30: (a, b) => b.gasto30 - a.gasto30 || gasto(a, b),
    total: (a, b) => b.gastoTotal - a.gastoTotal,
    situacao: (a, b) => PESO_SITUACAO[a.situacao] - PESO_SITUACAO[b.situacao] || gasto(a, b),
    novas: (a, b) => (b.criadaEm || '').localeCompare(a.criadaEm || ''),
    queda: (a, b) => (b.caiuEm || '').localeCompare(a.caiuEm || '') || gasto(a, b),
  };
  return [...itens].sort((a, b) => por[ordem](a, b) || a.nome.localeCompare(b.nome));
}

/**
 * Um bloco da lista agrupada: um grupo (principal + subcontas) ou uma conta avulsa sozinha (`grupo: null`).
 * Os números do bloco são a SOMA das contas que estão nele; nada é recalculado.
 */
export type BlocoDeContas = Ordenavel & {
  chave: string;
  grupo: GrupoDeContas | null;
  /** As contas do bloco que passaram no filtro: a principal primeiro, as subcontas na ordem escolhida. */
  contas: ContaControle[];
  gasto7: number;
  campAtivas: number;
  campTotal: number;
  comProblema: number;
};

/**
 * Agrupa as contas (já filtradas) por conta principal e ordena: os grupos pelo valor somado, as subcontas dentro.
 * Para o grupo, "situação" é a melhor entre as contas dele e as datas são as mais recentes.
 */
export function blocosDeContas(contas: ContaControle[], grupos: GrupoDeContas[], ordem: OrdemContas): BlocoDeContas[] {
  const grupo = new Map(grupos.map((g) => [g.chave, g]));
  const porChave = new Map<string, ContaControle[]>();
  for (const c of ordenarContas(contas, ordem)) {
    const chave = c.papel.grupo || `avulsa:${c.customerId}`;
    porChave.set(chave, [...(porChave.get(chave) || []), c]);
  }
  const soma = (cs: ContaControle[], campo: 'gastoHoje' | 'gasto7' | 'gasto30' | 'gastoTotal' | 'campAtivas' | 'campTotal') => cs.reduce((s, c) => s + c[campo], 0);
  const maisNova = (cs: ContaControle[], campo: 'criadaEm' | 'caiuEm') => cs.reduce<string | null>((m, c) => (c[campo] && (!m || c[campo]! > m) ? c[campo] : m), null);
  const blocos = [...porChave].map(([chave, cs]): BlocoDeContas => {
    const g = cs[0].papel.grupo ? grupo.get(chave) || null : null;
    const lista = cs[0].papel.grupo ? [...cs.filter((c) => c.papel.principal), ...cs.filter((c) => !c.papel.principal)] : cs;
    return {
      chave, grupo: g, contas: lista, nome: g?.nome || cs[0].papel.grupoNome || cs[0].nome,
      situacao: lista.reduce((m, c) => (PESO_SITUACAO[c.situacao] < PESO_SITUACAO[m] ? c.situacao : m), lista[0].situacao),
      gastoHoje: soma(lista, 'gastoHoje'), gasto7: soma(lista, 'gasto7'), gasto30: soma(lista, 'gasto30'), gastoTotal: soma(lista, 'gastoTotal'),
      campAtivas: soma(lista, 'campAtivas'), campTotal: soma(lista, 'campTotal'),
      criadaEm: maisNova(lista, 'criadaEm'), caiuEm: maisNova(lista, 'caiuEm'),
      comProblema: lista.filter((c) => !caida(c.situacao) && c.problemas.length > 0).length,
    };
  });
  return ordenarContas(blocos, ordem);
}

const TERMOS: Record<string, string> = {
  // situação de conta, campanha, faturamento e orçamento
  ENABLED: 'ativa', PAUSED: 'pausada', REMOVED: 'removida', SUSPENDED: 'suspensa', CANCELED: 'cancelada', CANCELLED: 'cancelada', CLOSED: 'encerrada',
  APPROVED: 'aprovado', PENDING: 'em análise', APPROVED_HELD: 'aprovado, retido',
  ELIGIBLE: 'veiculando', NOT_ELIGIBLE: 'não veicula', LIMITED: 'limitada', LEARNING: 'em aprendizado', ENDED: 'encerrada', MISCONFIGURED: 'mal configurada',
  // motivos de campanha
  CAMPAIGN_PAUSED: 'campanha pausada', CAMPAIGN_ENDED: 'campanha encerrada', CAMPAIGN_PENDING: 'ainda não começou', CAMPAIGN_DRAFT: 'rascunho',
  BIDDING_STRATEGY_LEARNING: 'lance em aprendizado', BIDDING_STRATEGY_LIMITED: 'lance limitado', BIDDING_STRATEGY_MISCONFIGURED: 'lance mal configurado', BIDDING_STRATEGY_CONSTRAINED: 'lance restrito',
  BUDGET_CONSTRAINED: 'limitada pelo orçamento', BUDGET_MISCONFIGURED: 'orçamento mal configurado',
  HAS_ADS_DISAPPROVED: 'anúncios reprovados', HAS_ADS_LIMITED_BY_POLICY: 'anúncios limitados por política', MOST_ADS_UNDER_REVIEW: 'anúncios em análise',
  AD_GROUPS_PAUSED: 'grupos pausados', AD_GROUP_ADS_PAUSED: 'anúncios pausados', NO_AD_GROUPS: 'sem grupos', NO_AD_GROUP_ADS: 'sem anúncios',
  PAYMENT_DECLINED: 'pagamento recusado', MISSING_BILLING_SETUP: 'sem faturamento',
  // canal e lance
  DEMAND_GEN: 'Demand Gen', SEARCH: 'Pesquisa', VIDEO: 'Vídeo', DISPLAY: 'Display', PERFORMANCE_MAX: 'Performance Max', SHOPPING: 'Shopping',
  MULTI_CHANNEL: 'Aplicativo', LOCAL: 'Local', SMART: 'Inteligente', HOTEL: 'Hotel', LOCAL_SERVICES: 'Serviços locais', TRAVEL: 'Viagem',
  MAXIMIZE_CONVERSIONS: 'maximizar conversões', MAXIMIZE_CONVERSION_VALUE: 'maximizar valor', TARGET_CPA: 'CPA desejado', TARGET_ROAS: 'ROAS desejado', MANUAL_CPC: 'CPC manual', TARGET_SPEND: 'maximizar cliques',
  MANUAL_CPV: 'CPV manual', MANUAL_CPM: 'CPM manual', TARGET_CPM: 'CPM desejado', TARGET_CPV: 'CPV desejado', TARGET_IMPRESSION_SHARE: 'parcela de impressões', ENHANCED_CPC: 'CPC otimizado', COMMISSION: 'comissão',
  UNKNOWN: 'não identificado', UNSPECIFIED: 'não informado', NONE: 'nenhum', INACTIVE: 'inativa', ACTIVE: 'ativa', HIDDEN: 'oculta',
  // conversões
  CONVERSION_TRACKING_MANAGED_BY_SELF: 'feito pela própria conta', CONVERSION_TRACKING_MANAGED_BY_THIS_MANAGER: 'feito por esta administradora',
  CONVERSION_TRACKING_MANAGED_BY_ANOTHER_MANAGER: 'feito por outra administradora', NOT_CONVERSION_TRACKED: 'sem rastreamento de conversões',
  MANY_PER_CLICK: 'todas por clique', ONE_PER_CLICK: 'uma por clique',
  UPLOAD_CLICKS: 'importada por clique', WEBPAGE: 'tag no site', GOOGLE_ANALYTICS_4_PURCHASE: 'compra do GA4', GOOGLE_ANALYTICS_4_CUSTOM: 'evento do GA4', UPLOAD_CALLS: 'importada por ligação',
  PURCHASE: 'compra', DEFAULT: 'padrão', PAGE_VIEW: 'visita', BEGIN_CHECKOUT: 'início de checkout', ADD_TO_CART: 'carrinho', SUBMIT_LEAD_FORM: 'lead', SIGNUP: 'cadastro',
  // inelegibilidade de pagar por conversão
  NOT_ENOUGH_CONVERSIONS: 'poucas conversões', CONVERSION_LAG_TOO_HIGH: 'conversão demora muito', HAS_CAMPAIGN_WITH_SHARED_BUDGET: 'campanha com orçamento compartilhado',
  HAS_UPLOAD_CLICKS_CONVERSION: 'usa conversão importada', AVERAGE_DAILY_SPEND_TOO_HIGH: 'gasto diário alto', ANALYSIS_NOT_COMPLETE: 'análise não terminou', OTHER: 'outro motivo',
  // anúncios e política
  DISAPPROVED: 'reprovado', APPROVED_LIMITED: 'aprovado com limite', AREA_OF_INTEREST_ONLY: 'só em área de interesse',
  MISLEADING_CONTENT: 'Conteúdo enganoso', UNACCEPTABLE_BUSINESS_PRACTICES: 'Práticas comerciais inaceitáveis', UNRELIABLE_CLAIMS: 'Alegações não confiáveis',
  CIRCUMVENTING_SYSTEMS: 'Burlar sistemas', DESTINATION_NOT_WORKING: 'Página de destino fora do ar', DESTINATION_MISMATCH: 'Destino diferente do anúncio',
  DESTINATION_EXPERIENCE: 'Experiência de destino', MALICIOUS_SOFTWARE: 'Software malicioso', COMPROMISED_SITE: 'Site comprometido',
  HEALTH_IN_PERSONALIZED_ADS: 'Saúde em anúncio personalizado', TRADEMARKS_IN_AD_TEXT: 'Marca registrada no texto', SEXUAL_CONTENT: 'Conteúdo sexual',
  // histórico de alterações
  CREATE: 'criou', UPDATE: 'alterou', REMOVE: 'removeu',
  CAMPAIGN: 'campanha', CAMPAIGN_BUDGET: 'orçamento', AD_GROUP: 'grupo de anúncios', AD_GROUP_AD: 'anúncio', AD: 'anúncio', CAMPAIGN_CRITERION: 'segmentação da campanha',
  AD_GROUP_CRITERION: 'segmentação do grupo', ASSET: 'recurso', CAMPAIGN_ASSET: 'recurso da campanha', AD_GROUP_ASSET: 'recurso do grupo', CUSTOMER_ASSET: 'recurso da conta',
  AD_GROUP_BID_MODIFIER: 'ajuste de lance', ASSET_SET: 'conjunto de recursos',
  GOOGLE_ADS_WEB_CLIENT: 'no site do Google Ads', GOOGLE_ADS_API: 'pela API (painel ou ferramenta)', GOOGLE_ADS_MOBILE_APP: 'no aplicativo', GOOGLE_ADS_EDITOR: 'no Google Ads Editor',
  GOOGLE_ADS_AUTOMATED_RULE: 'regra automática', GOOGLE_ADS_SCRIPTS: 'script', GOOGLE_ADS_BULK_UPLOAD: 'envio em massa', GOOGLE_ADS_RECOMMENDATIONS: 'recomendação do Google', INTERNAL_TOOL: 'ferramenta do Google',
  // acessos
  ADMIN: 'administrador', STANDARD: 'padrão', READ_ONLY: 'só leitura', EMAIL_ONLY: 'só e-mail',
};

/** Termo do Google em português. O que não está na lista vira o texto padrão (nunca o código cru em inglês). */
export const termo = (v: string | null | undefined, padrao = 'outro'): string => {
  if (!v) return '';
  return TERMOS[v] ?? TERMOS[v.toUpperCase()] ?? padrao;
};

// Motivos de política e de suspensão chegam como texto livre (do e-mail do Google ou do monitor), parte em inglês.
// Este é o dicionário único: o que casar com um padrão sai com o nome em português; texto em inglês que não casar
// vira o texto padrão. Texto que já está em português passa como veio.
const MOTIVOS: [RegExp, string][] = [
  [/unacceptable business|pr[aá]ticas comerciais/i, 'Práticas comerciais inaceitáveis'],
  [/circumvent|evas[aã]o de sistemas|burlar/i, 'Burlar sistemas'],
  [/exag+er+ated|inaccurate claims|unreliable claims/i, 'Alegações exageradas ou falsas'],
  [/negative events|shocking|imagery/i, 'Imagens ou acontecimentos negativos'],
  [/misleading ad design/i, 'Formato de anúncio enganoso'],
  [/misleading|misrepresent/i, 'Conteúdo enganoso'],
  [/clickbait/i, 'Clickbait / sensacionalismo'],
  [/compromised site/i, 'Site comprometido'],
  [/malicious|malware|unwanted software/i, 'Software malicioso'],
  [/religio/i, 'Crença religiosa em anúncio personalizado'],
  [/health|sa[uú]de/i, 'Saúde em anúncio personalizado'],
  [/speculative financial/i, 'Produtos financeiros especulativos'],
  [/consumer finance|financial/i, 'Serviços financeiros'],
  [/suspicious payment|pagamento suspeit/i, 'Pagamento suspeito'],
  [/unpaid|billing|payment/i, 'Problema de pagamento'],
  [/privac/i, 'Privacidade'],
  [/non family safe|sexual|adult/i, 'Conteúdo adulto'],
  [/casino|gambl|jogos de azar/i, 'Jogos de azar'],
  [/copyright/i, 'Conteúdo com direito autoral'],
  [/trademark/i, 'Marca registrada'],
  [/counterfeit/i, 'Produto falsificado'],
  [/destination not working/i, 'Página de destino não funciona'],
  [/destination mismatch/i, 'Destino diferente do anúncio'],
  [/destination/i, 'Problema na página de destino'],
  [/video unavailable/i, 'Vídeo indisponível'],
  [/alcohol/i, 'Bebida alcoólica'], [/political/i, 'Conteúdo político'], [/dangerous|weapons/i, 'Produto perigoso'],
  [/inappropriate/i, 'Conteúdo inadequado'], [/editorial|capitali[sz]ation|punctuation/i, 'Regras de texto do anúncio'],
  [/n[aã]o identificado/i, 'Motivo não identificado'],
];
const PARECE_INGLES = /\b(the|of|and|or|in|ads?|policy|policies|content|requirements?|account|violation|systems?|unknown|site|products?|games?|safe|not|with)\b/i;

/** Motivo de política ou de suspensão em português. Vazio devolve null. */
export function motivoEmPortugues(v: string | null | undefined): string | null {
  const t = String(v ?? '').replace(/\s*<https?.*$/i, '').trim();
  if (!t) return null;
  if (/^[A-Z0-9_]+$/.test(t)) return TERMOS[t] ?? 'Outra política do Google';
  for (const [padrao, nome] of MOTIVOS) if (padrao.test(t)) return nome;
  if (PARECE_INGLES.test(t)) return 'Outra política do Google';
  return t.charAt(0).toUpperCase() + t.slice(1);
}

/** O login desta conta não serve mais (sem permissão, autorização vencida ou retirada): o conserto é reconectar. */
export const erroDeLogin = (erro: string | null | undefined) => /permission|invalid_grant|unauthori[sz]ed|unauthenticated|revoked|expired|token/i.test(String(erro || ''));

/** Erro que o Google devolveu, em português. */
export function erroEmPortugues(erro: string | null | undefined): string {
  const t = String(erro || '').trim();
  if (!t) return '';
  if (/does not have permission|permission_denied|user_permission/i.test(t)) return 'O login não tem permissão nesta conta: reconecte com um login que tenha acesso.';
  if (/invalid_grant|revoked|expired|unauthenticated|unauthori[sz]ed|token/i.test(t)) return 'A autorização do login venceu ou foi retirada: reconecte a conta.';
  if (/not.?enabled|customer_not_enabled|deactivated/i.test(t)) return 'O Google diz que a conta não está habilitada.';
  if (/quota|resource_exhausted|rate/i.test(t)) return 'A cota de consultas do Google acabou por agora.';
  if (/problem with the request|invalid_argument|bad request/i.test(t)) return 'O Google recusou o pedido desta conta.';
  if (/timeout|timed out|unavailable|internal/i.test(t)) return 'O Google não respondeu a tempo.';
  return PARECE_INGLES.test(t) || /^[\x00-\x7F]+$/.test(t) && /\b(is|was|error|failed|request|caller)\b/i.test(t) ? 'O Google devolveu um erro nesta conta.' : t;
}

export const NIVEL_DE_RISCO: Record<string, string> = { alto: 'alto', medio: 'médio', baixo: 'baixo', suspensa: 'suspensa' };

/** 1234567890 → 123-456-7890 */
export const numeroDaConta = (id: string): string => {
  const d = String(id || '').replace(/\D/g, '');
  return d.length === 10 ? `${d.slice(0, 3)}-${d.slice(3, 6)}-${d.slice(6)}` : d;
};

/** 'AAAA-MM-DD HH:MM:SS' (UTC do SQLite) → ISO com Z. */
export const isoUtc = (v: unknown): string | null => {
  if (!v) return null;
  const s = String(v).trim().replace(' ', 'T');
  const t = Date.parse(/[zZ]|[+-]\d\d:?\d\d$/.test(s) ? s : `${s}Z`);
  return Number.isFinite(t) ? new Date(t).toISOString() : null;
};

/** Dia de hoje no horário de Brasília (o gasto é gravado no dia da conta). `menos` = dias para trás. */
export const diaBrt = (agora = Date.now(), menos = 0): string => new Date(agora - 3 * 3600_000 - menos * 86400_000).toISOString().slice(0, 10);
