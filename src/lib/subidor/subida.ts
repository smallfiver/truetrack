/**
 * SUBIDOR — subir campanhas (conector MCP e tela /subir). Dois passos, sempre:
 *   1. preparar: confere contas, monta a prévia e pede ao Google para VALIDAR cada cópia (nada é criado). Grava um plano.
 *   2. confirmar: só com o plano preparado e não vencido; cria conta por conta pelo motor de "Duplicar campanha"
 *      (tag nativa + META COMPRA, mercado, vídeos, logo e textos variados, aviso completo no grupo).
 */
import { d1Query } from '../d1';
import { createSessionToken, SESSION_COOKIE, type SessionUser } from '../session';
import { achaMercado, MERCADOS } from '../mercados';
import { contasParaSubida, type ContaSubida } from './leitura';
import { FORMATOS, estruturaDoFormato, videosPorConta, type Formato, type EstruturaPedida } from './formatos';
import { PAISES, IDIOMAS } from '../locais-google';
import type { TextosLivres } from '../traduzir-campanha';

export const MAX_CONTAS = 10;
const VALIDADE_MS = 30 * 60_000;
const PAUSA_ENTRE_CONTAS_MS = 4_000; // ritmo humano entre contas (o mesmo cuidado do agente)
const ORIGEM_INTERNA = process.env.APP_INTERNAL_URL || (process.env.NODE_ENV === 'production' ? 'http://127.0.0.1:3100' : 'http://127.0.0.1:3000');

export type PedidoSubida = {
  modelo_conta: string; modelo_campanha_id: string; contas: string[]; nome: string;
  orcamento?: number; lance?: 'MAX' | 'CPA'; cpa?: number; ativar?: boolean; inicio?: string;
  formato?: Formato; anuncios_por_grupo?: number; videos?: string[]; url_final?: string; mercado?: string; produto?: string; variar?: boolean;
  gestor?: string; // nome que vai no aviso do grupo; padrão = nome de quem subiu
  // Subida do jeito de quem sobe (acesso total da equipe, pedido do dono 12/12):
  locais?: { paises?: string[]; excluir?: string[]; idiomas?: string[]; mundo?: boolean }; // nome, código (BR) ou id do Google
  textos?: TextosLivres; logo_url?: string; estrutura?: EstruturaPedida; // estrutura = formato "livre"
};

/** Nome ("Brasil"), código ("BR"/"es") ou id do Google → id. */
function idLocal(lista: { id: string; cod: string; nome: string }[], v: string, o: string): string {
  const t = String(v).trim().toLowerCase();
  const achou = lista.find((x) => x.id === t || x.cod.toLowerCase() === t || x.nome.toLowerCase() === t);
  if (!achou) throw new Error(`${o} desconhecido: "${v}".`);
  return achou.id;
}
function locaisDoPedido(l: PedidoSubida['locais']) {
  if (!l) return null;
  return { mundo: l.mundo === true, paises: (l.paises || []).map((x) => idLocal(PAISES, x, 'País')),
    excluir: (l.excluir || []).map((x) => idLocal(PAISES, x, 'País')), idiomas: (l.idiomas || []).map((x) => idLocal(IDIOMAS, x, 'Idioma')) };
}
type Item = { customerId: string; conta: string; nome: string; validado: boolean; erro?: string; videos: string[] };
type Plano = { pedido: PedidoSubida; produto: string; modeloCid: string; itens: Item[] };
export type ResultadoItem = { conta: string; nome: string; ok: boolean; campaignId?: string; avisouGrupo?: boolean; erro?: string; avisos?: string[] };

const tabela = () => d1Query(`CREATE TABLE IF NOT EXISTS upfiy_subidor_planos (
  id INTEGER PRIMARY KEY AUTOINCREMENT, user_id TEXT NOT NULL, created_at TEXT DEFAULT CURRENT_TIMESTAMP,
  status TEXT NOT NULL DEFAULT 'pendente', plano TEXT NOT NULL, resultado TEXT)`);

type RespDuplicar = { ok?: boolean; nadaCriado?: boolean; orcamento?: number; urlFinal?: string; estrutura?: unknown; avisos?: string[]; campaignId?: string; avisouGrupo?: boolean };

async function chamarDuplicar(user: SessionUser, corpo: Record<string, unknown>): Promise<RespDuplicar> {
  const { token } = createSessionToken(user.id);
  const r = await fetch(`${ORIGEM_INTERNA}/api/products/duplicar-campanha`, {
    method: 'POST', headers: { 'content-type': 'application/json', cookie: `${SESSION_COOKIE}=${token}` },
    body: JSON.stringify(corpo), cache: 'no-store', signal: AbortSignal.timeout(110_000),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(String(j?.error || `duplicar-campanha respondeu ${r.status}`));
  return j as RespDuplicar;
}

export function acharConta(contas: ContaSubida[], ref: string): ContaSubida | null {
  const t = String(ref || '').trim().toLowerCase(), num = t.replace(/\D/g, '');
  if (!t) return null;
  return contas.find((c) => (num.length === 10 && c.customerId === num) || c.nome.toLowerCase() === t)
    || contas.find((c) => c.nome.toLowerCase().includes(t)) || null;
}

/** Corpo do "Duplicar campanha" para um item (sem validar/previa). */
function corpoDoItem(p: Plano, it: Item): Record<string, unknown> {
  const q = p.pedido;
  return {
    product: p.produto, customer_id: p.modeloCid, campaign_id: q.modelo_campanha_id, para_customer_id: it.customerId, nome: it.nome,
    meta: 'truetrack', principal: 'truetrack', ativar: q.ativar === true, aviso_completo: true, gestor_nome: q.gestor,
    ...(q.orcamento ? { orcamento: q.orcamento } : {}), ...(q.lance ? { lance: q.lance } : {}), ...(q.cpa ? { cpa: q.cpa } : {}),
    ...(q.inicio ? { inicio: q.inicio } : {}), ...(q.url_final ? { url_final: q.url_final } : {}), ...(q.mercado ? { mercado: q.mercado } : {}),
    // Formato do time vira a estrutura de grupos × anúncios; "igual" copia como está (vídeos, se vierem, trocam 1 por 1).
    ...(q.formato === 'livre' && q.estrutura ? { estrutura: q.estrutura } : (() => { const e = estruturaDoFormato(q.formato || 'igual', it.videos, q.anuncios_por_grupo); return e ? { estrutura: e } : it.videos.length ? { videos: it.videos } : {}; })()),
    ...(q.locais && !q.mercado ? { locais: locaisDoPedido(q.locais) } : {}), ...(q.textos ? { textos: q.textos } : {}), ...(q.logo_url ? { logo_url: q.logo_url } : {}),
    // Conta diferente da original: logo e títulos levemente variados (pedido do dono, 18/10). Mercado já reescreve o texto.
    ...(it.customerId !== p.modeloCid && q.variar !== false ? { logo_ia: !q.logo_url, variar_textos: !q.mercado && !q.textos } : {}),
  };
}

async function produtoDaCampanha(cid: string, campId: string, conta: ContaSubida): Promise<string | null> {
  const r = await d1Query('SELECT product_name FROM upfiy_campaign_settings WHERE customer_id = ? AND campaign_id = ?', [cid, campId]).catch(() => []);
  return (r[0]?.product_name as string) || conta.ofertas[0] || null;
}

export function validarPedido(q: PedidoSubida): string | null {
  if (!q.modelo_conta || !/^\d{6,}$/.test(String(q.modelo_campanha_id || '').replace(/\D/g, ''))) return 'Diga a campanha modelo (conta e id da campanha).';
  if (!Array.isArray(q.contas) || !q.contas.length) return 'Diga em quais contas subir.';
  if (q.contas.length > MAX_CONTAS) return `No máximo ${MAX_CONTAS} contas por subida.`;
  if (String(q.nome || '').trim().length < 4) return 'Dê um nome para a campanha.';
  if (q.orcamento != null && !(Number(q.orcamento) > 0)) return 'Orçamento por dia inválido.';
  if (q.lance === 'CPA' && !(Number(q.cpa) > 0)) return 'Lance CPA precisa do valor do CPA alvo.';
  if (q.mercado && !achaMercado(q.mercado)) return `Mercado desconhecido. Use um destes: ${MERCADOS.map((m) => m.codigo).join(', ')}.`;
  if (q.inicio && !/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(q.inicio)) return 'Início no formato AAAA-MM-DD HH:MM:SS.';
  if (q.url_final && !/^https:\/\/[^\s]+\.[^\s]+$/i.test(q.url_final)) return 'Página de destino precisa ser um link https completo.';
  if (q.formato && !FORMATOS[q.formato]) return `Formato desconhecido. Use: ${Object.keys(FORMATOS).join(', ')}.`;
  if (q.formato === 'livre') { if (!q.estrutura?.grupos?.length) return 'Formato livre: mande a estrutura (grupos, cada um com nome e anúncios {link, nome}).'; }
  else if (q.formato && q.formato !== 'igual' && !q.videos?.length) return `O formato ${FORMATOS[q.formato].nome} precisa dos links dos vídeos.`;
  try { locaisDoPedido(q.locais); } catch (e) { return e instanceof Error ? e.message : String(e); }
  if (q.locais && !q.locais.mundo && !q.locais.paises?.length) return 'Diga os países, ou mundo: true (mundo todo só com as exclusões).';
  return null;
}

/** Passo 1: prévia + validação no Google. Não cria nada. */
export async function prepararSubida(q: PedidoSubida, user: SessionUser) {
  const erro = validarPedido(q);
  if (erro) throw new Error(erro);
  const contas = await contasParaSubida();
  const modelo = acharConta(contas, q.modelo_conta);
  if (!modelo) throw new Error(`Conta modelo "${q.modelo_conta}" não encontrada.`);
  const campId = String(q.modelo_campanha_id).replace(/\D/g, '');
  const produto = q.produto || await produtoDaCampanha(modelo.customerId, campId, modelo);
  if (!produto) throw new Error('Não achei a oferta (produto) desta campanha. Diga o produto.');

  const destinos = q.contas.map((ref) => ({ ref, c: acharConta(contas, ref) }));
  const faltando = destinos.filter((d) => !d.c).map((d) => d.ref);
  if (faltando.length) throw new Error(`Contas não encontradas: ${faltando.join(', ')}.`);
  const unicas = [...new Map(destinos.map((d) => [d.c!.customerId, d.c!])).values()];

  const previa = await chamarDuplicar(user, { product: produto, customer_id: modelo.customerId, campaign_id: campId, nome: q.nome.trim(), previa: true, ...(q.mercado ? { mercado: q.mercado } : {}) });
  const gestor = String(q.gestor || user.user_metadata?.name || user.email).slice(0, 40);
  const plano: Plano = { pedido: { ...q, modelo_campanha_id: campId, gestor }, produto, modeloCid: modelo.customerId, itens: [] };
  const lotes = videosPorConta(q.formato || 'igual', q.videos || [], unicas.length);
  for (const [k, c] of unicas.entries()) {
    const nome = unicas.length > 1 ? `${q.nome.trim()} - ${c.nome}` : q.nome.trim();
    const it: Item = { customerId: c.customerId, conta: c.nome, nome, validado: false, videos: lotes[k] };
    if (c.status === 'suspensa' || c.status === 'sem_login') it.erro = c.status === 'suspensa' ? 'conta suspensa' : 'conta sem login no TrueTrack';
    else {
      try {
        const v = await chamarDuplicar(user, { ...corpoDoItem(plano, it), validar: true, logo_ia: false, variar_textos: false });
        it.validado = !!v.ok && !!v.nadaCriado;
        if (!it.validado) it.erro = 'o Google não validou (ou já existe campanha com esse nome)';
      } catch (e) { it.erro = e instanceof Error ? e.message : String(e); }
    }
    plano.itens.push(it);
  }
  await tabela();
  await d1Query('INSERT INTO upfiy_subidor_planos (user_id, plano) VALUES (?, ?)', [user.id, JSON.stringify(plano)]);
  const id = Number((await d1Query('SELECT MAX(id) AS id FROM upfiy_subidor_planos WHERE user_id = ?', [user.id]))[0]?.id);
  return {
    plano_id: id, valido_por_minutos: VALIDADE_MS / 60_000, produto, modelo: { conta: modelo.nome, campanha_id: campId },
    campanha: {
      orcamento_dia: q.orcamento || previa.orcamento, lance: q.lance === 'CPA' ? `CPA alvo ${q.cpa}` : q.lance || 'igual à original',
      nasce: q.ativar ? 'ATIVA' : 'PAUSADA', inicio: q.inicio || 'agora', mercado: q.mercado || 'igual à original',
      pagina: q.url_final || previa.urlFinal, meta: 'NATIVE TAG + META COMPRA (criada na conta se faltar)',
      formato: FORMATOS[q.formato || 'igual'].nome, estrutura_do_modelo: previa.estrutura,
      local_e_idioma: q.mercado ? `mercado ${q.mercado}` : q.locais ? q.locais : 'igual ao modelo',
      textos: q.textos || (q.variar === false ? 'iguais ao modelo' : 'levemente variados pela IA em outra conta'),
      logo: q.logo_url || (q.variar === false ? 'igual ao modelo' : 'novo, gerado por IA em outra conta'),
      utm: '{PF}-{VIDEO}-{TIPO} no utm_source de cada anúncio',
    },
    contas: plano.itens.map((i) => ({
      conta: i.conta, nome_campanha: i.nome, pronta: i.validado, problema: i.erro || null,
      grupos_e_anuncios: (() => { const e = q.formato === 'livre' ? q.estrutura! : estruturaDoFormato(q.formato || 'igual', i.videos, q.anuncios_por_grupo); return e ? e.grupos.map((g) => `${g.nome}: ${g.anuncios.map((a) => a.nome).join(', ')}`) : 'igual ao modelo'; })(),
      dominio: contas.find((x) => x.customerId === i.customerId)?.dominios[0] || null,
      tag_nativa: contas.find((x) => x.customerId === i.customerId)?.temTagNativa ? 'já existe' : 'conferida na hora (criada se faltar)',
    })),
    avisos: previa.avisos || [],
    proximo_passo: 'Mostre esta prévia ao usuário. Só chame confirmar_subida com este plano_id depois que ele responder "confirmo".',
  };
}

/** Passo 2: cria de verdade as contas que validaram. */
export async function confirmarSubida(planoId: number, user: SessionUser): Promise<{ resultados: ResultadoItem[] }> {
  await tabela();
  const linha = (await d1Query('SELECT * FROM upfiy_subidor_planos WHERE id = ? AND user_id = ?', [planoId, user.id]))[0];
  if (!linha) throw new Error('Plano não encontrado. Prepare a subida de novo.');
  if (linha.status !== 'pendente') throw new Error('Este plano já foi usado. Prepare outra subida.');
  const idade = Date.now() - Date.parse(String(linha.created_at).replace(' ', 'T') + 'Z');
  if (!(idade >= 0) || idade > VALIDADE_MS) {
    await d1Query("UPDATE upfiy_subidor_planos SET status = 'expirado' WHERE id = ?", [planoId]);
    throw new Error('Plano vencido (mais de 30 min). Prepare de novo.');
  }
  // Trava contra confirmar duas vezes: muda o status e relê; só segue quem achar 'executando' com o próprio carimbo.
  const carimbo = `executando:${Date.now()}:${Math.random().toString(36).slice(2)}`;
  await d1Query("UPDATE upfiy_subidor_planos SET status = ? WHERE id = ? AND status = 'pendente'", [carimbo, planoId]);
  const dono = (await d1Query('SELECT status FROM upfiy_subidor_planos WHERE id = ?', [planoId]))[0];
  if (dono?.status !== carimbo) throw new Error('Este plano já está sendo executado.');

  const p = JSON.parse(String(linha.plano)) as Plano;
  const resultados: ResultadoItem[] = [];
  for (const it of p.itens) {
    if (!it.validado) { resultados.push({ conta: it.conta, nome: it.nome, ok: false, erro: it.erro || 'não validou na prévia' }); continue; }
    if (resultados.some((r) => r.ok)) await new Promise((r) => setTimeout(r, PAUSA_ENTRE_CONTAS_MS));
    try {
      const r = await chamarDuplicar(user, corpoDoItem(p, it));
      resultados.push({ conta: it.conta, nome: it.nome, ok: true, campaignId: r.campaignId, avisouGrupo: r.avisouGrupo, avisos: r.avisos });
    } catch (e) {
      resultados.push({ conta: it.conta, nome: it.nome, ok: false, erro: e instanceof Error ? e.message : String(e) });
    }
  }
  await d1Query("UPDATE upfiy_subidor_planos SET status = 'feito', resultado = ? WHERE id = ?", [JSON.stringify(resultados), planoId]);
  return { resultados };
}
