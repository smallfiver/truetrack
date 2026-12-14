import type { ConferenciaCampanha } from '@/lib/aviso-campanha-conferencia';

/**
 * Texto do aviso que vai pro grupo do WhatsApp quando o painel sobe uma campanha (Duplicar / Novo teste).
 * Primeiro a campanha NOVA completa (orçamento, lance, meta, local, página, UTMs, anúncios); a origem vai só no fim.
 * Formato do WhatsApp: *negrito*.
 */
export type DadosAvisoCampanha = {
  teste: boolean;            // true = Novo teste de criativos; false = campanha duplicada
  tipo: string;              // ex.: "Demand Gen"
  produto: string;
  nome: string;              // nome da campanha nova
  origemNome: string;        // nome da campanha de origem (ou molde)
  contaDestino: string;
  contaOrigem?: string | null; // só quando a cópia vai para OUTRA conta
  orcamento: number;
  resumo: string;            // ex.: "1 grupo(s), 15 anúncio(s)"
  ativa: boolean;
  tagCriada?: boolean;
  avisos?: string[];
  gestor?: string | null;
  quem: string;
  quando: string;
  meta?: string | null;      // ex.: "TrueTrack - Compra"
  local?: string | null;     // ex.: "Brasil · Português"
  conferencia?: ConferenciaCampanha | null; // o que o Google realmente criou
  lance?: string | null;     // ex.: "CPA alvo R$ 67" ou "Maximizar conversões"
  inicio?: string | null;    // ex.: "12/12 00:00"
};

const corta = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s);

const ROTULO_STATUS: [string, string][] = [
  ['APPROVED', 'aprovado'], ['APPROVED_LIMITED', 'limitado'], ['DISAPPROVED', 'reprovado'], ['UNKNOWN', 'em análise'], ['UNSPECIFIED', 'em análise'],
];

function linhasConferencia(c: ConferenciaCampanha): string[] {
  const l: string[] = [];
  if (c.dominio) {
    const abre = c.paginaAbre === null || c.paginaAbre === undefined ? '' : c.paginaAbre ? ' · abre ✅' : ' · ❌ NÃO abre';
    const gtm = !c.paginaAbre ? '' : c.paginaGtm ? ' · GTM ✅' : ' · ❌ sem GTM';
    l.push(`🌐 Página: ${c.dominio}${abre}${gtm}`);
  }
  if (c.anuncios === 0) l.push('⚠️ UTMs: sem anúncios para conferir');
  else if (c.semUtm) l.push(`🔗 UTMs: ❌ faltando em ${c.semUtm} de ${c.anuncios} anúncio(s): a venda não será atribuída`);
  else l.push(`🔗 UTMs: ✅ ok em ${c.anuncios} de ${c.anuncios} anúncio(s)`);
  if (c.marcacaoAuto === false) l.push('❌ Marcação automática (gclid) desligada na conta');
  const partes = ROTULO_STATUS.filter(([k]) => c.status[k]).map(([k, r]) => `${c.status[k]} ${r}`);
  if (partes.length) l.push(`📝 Anúncios: ${partes.join(', ')}`);
  return l;
}

// Formato curto (dono 09/12/2026): o que houve · onde · o que fazer. Orçamento, lance, meta, local e origem ficam no painel.
export function textoCampanhaCriada(d: DadosAvisoCampanha): string {
  const avisos = [...new Set((d.avisos || []).map((a) => a.trim()).filter(Boolean))];
  const c = d.conferencia;
  const erros = c ? linhasConferencia(c).filter((l) => l.includes('❌') || l.startsWith('⚠️')) : [];
  const ruim = erros.length > 0;
  return [
    `${ruim ? '🔴' : '🟢'} *${d.teste ? 'Teste de criativos' : 'Campanha nova'}* · ${d.produto}`,
    `"${corta(d.nome, 50)}" · ${d.contaDestino} · 👤 ${d.gestor || 'sem gestor'}`,
    ...erros.slice(0, 3),
    ...avisos.slice(0, 2).map((a) => `⚠️ ${corta(a, 120)}`),
    ruim
      ? '👉 *Fazer:* corrigir os ❌ antes de gastar'
      : d.ativa ? 'Nada a fazer. Conferência ok ✅' : '👉 *Fazer:* revisar e ativar (criada pausada)',
  ].join('\n');
}

// Formato COMPLETO (pedido de 11/12/2026 para as subidas do time): modelo, orçamento, lance, meta, início, local, página, UTMs, anúncios, gestor.
export function textoCampanhaCompleta(d: DadosAvisoCampanha): string {
  const avisos = [...new Set((d.avisos || []).map((a) => a.trim()).filter(Boolean))];
  const conf = d.conferencia ? linhasConferencia(d.conferencia) : [];
  const ruim = conf.some((l) => l.includes('❌') || l.startsWith('⚠️'));
  return [
    `${ruim ? '🔴' : '🟢'} *${d.teste ? 'Teste de criativos' : 'Campanha nova'}* · ${d.produto}`,
    `📌 "${d.nome}"`,
    `🏦 Conta: ${d.contaDestino}${d.contaOrigem ? ` (modelo da ${d.contaOrigem})` : ''}`,
    `🧩 Modelo: ${d.tipo} · ${d.resumo}`,
    `💰 Orçamento: R$ ${d.orcamento.toLocaleString('pt-BR')}/dia${d.lance ? ` · Lance: ${d.lance}` : ''}`,
    `🎯 Meta: ${d.meta || 'metas padrão da conta'}${d.tagCriada ? ' (tag nativa criada agora)' : ''}`,
    `🕛 Início: ${d.inicio || 'agora'} · ${d.ativa ? 'ATIVA' : 'PAUSADA'}`,
    ...(d.local ? [`🌎 Local: ${d.local}`] : []),
    ...conf,
    ...avisos.slice(0, 4).map((a) => `⚠️ ${corta(a, 160)}`),
    `👤 Gestor: ${d.gestor || 'sem gestor'} · subiu: ${d.quem} · ${d.quando}`,
    ruim ? '👉 *Fazer:* corrigir os ❌ antes de gastar' : d.ativa ? '✅ Conferência ok' : '👉 *Fazer:* revisar e ativar (criada pausada)',
  ].join('\n');
}
