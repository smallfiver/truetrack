/**
 * Conector MCP = o painel TrueTrack inteiro pelo Claude do time.
 * - painel_rotas / painel_ler: qualquer tela do painel (GET), com o login de quem chama.
 * - painel_acao: qualquer ação do painel (POST/PATCH/DELETE), direto (acesso total da equipe, pedido do dono 11/12), com histórico em upfiy_mcp_acoes.
 * - Atalhos prontos (métricas, criativos, país, páginas) reaproveitam as ferramentas do agente geral e as rotas do painel.
 * Rotas de login, chaves e do próprio conector ficam bloqueadas.
 */
import { d1Query } from '../d1';
import { createSessionToken, SESSION_COOKIE, type SessionUser } from '../session';
import { FERRAMENTAS_LEITURA } from '../agente/ferramentas';
import ROTAS from './rotas-painel.json';

export type FerramentaMcp = { name: string; description: string; inputSchema: Record<string, unknown>; rodar: (args: Record<string, unknown>, user: SessionUser) => Promise<unknown> };

const ORIGEM_INTERNA = process.env.APP_INTERNAL_URL || (process.env.NODE_ENV === 'production' ? 'http://127.0.0.1:3100' : 'http://127.0.0.1:3000');
const MAX_CARACTERES = 90_000; // resposta maior que isso é cortada (o Claude não lê bem JSON gigante)
const BLOQUEADAS = [/^\/api\/auth(\/|$)/, /^\/api\/ai\/(key|provedor)/, /^\/api\/mcp(\/|$)/, /^\/api\/subir\/chave-mcp/, /^\/api\/webhooks(\/|$)/, /^\/api\/extensao(\/|$)/];

type Rota = { rota: string; metodos: string[]; para: string; query: string[]; corpo: string[] };
const CATALOGO = ROTAS as Rota[];

const cookieDe = (user: SessionUser) => `${SESSION_COOKIE}=${createSessionToken(user.id).token}`;
export const ctxDe = (user: SessionUser) => ({ origem: ORIGEM_INTERNA, cookie: cookieDe(user) });

/** Confere a rota: precisa estar no catálogo (aceita [param] no lugar de um pedaço) e não pode ser bloqueada. */
export function validarRota(caminho: string, metodo: string): string {
  const limpo = String(caminho || '').split('?')[0].replace(/\/+$/, '');
  if (!/^\/api\/[\w\-/.%]+$/.test(limpo) || limpo.includes('..')) throw new Error('Rota inválida. Use painel_rotas para ver as rotas.');
  if (BLOQUEADAS.some((re) => re.test(limpo))) throw new Error('Esta rota não fica disponível pelo conector (login, chaves e o próprio conector).');
  const achou = CATALOGO.find((r) => new RegExp('^' + r.rota.replace(/\[[^\]]+\]/g, '[^/]+') + '$').test(limpo));
  if (!achou) throw new Error(`Rota ${limpo} não existe no painel. Use painel_rotas.`);
  if (!achou.metodos.includes(metodo)) throw new Error(`${limpo} não aceita ${metodo} (aceita: ${achou.metodos.join(', ')}).`);
  return limpo;
}

function cortar(texto: string): string {
  return texto.length <= MAX_CARACTERES ? texto : `${texto.slice(0, MAX_CARACTERES)}\n…[resposta cortada: ${texto.length} caracteres. Filtre por produto/período ou peça menos dados.]`;
}

async function chamar(user: SessionUser, metodo: string, caminho: string, query?: Record<string, unknown>, corpo?: unknown): Promise<string> {
  const rota = validarRota(caminho, metodo);
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(query || {})) if (v !== undefined && v !== null && v !== '') qs.set(k, String(v));
  const r = await fetch(`${ORIGEM_INTERNA}${rota}${qs.size ? `?${qs}` : ''}`, {
    method: metodo, cache: 'no-store', signal: AbortSignal.timeout(280_000), // GA4 + Tag Manager leva até 3 min
    headers: { cookie: cookieDe(user), ...(corpo !== undefined ? { 'content-type': 'application/json' } : {}) },
    ...(corpo !== undefined ? { body: JSON.stringify(corpo) } : {}),
  });
  const texto = await r.text();
  if (!r.ok) throw new Error(`${rota} respondeu ${r.status}: ${texto.slice(0, 400)}`);
  return cortar(texto);
}

const tabelaAcoes = () => d1Query(`CREATE TABLE IF NOT EXISTS upfiy_mcp_acoes (
  id INTEGER PRIMARY KEY AUTOINCREMENT, user_id TEXT NOT NULL, created_at TEXT DEFAULT CURRENT_TIMESTAMP,
  status TEXT NOT NULL DEFAULT 'pendente', metodo TEXT NOT NULL, rota TEXT NOT NULL, query TEXT, corpo TEXT, resultado TEXT)`);

const PERIODO = {
  dias: { type: 'number', description: 'Últimos N dias (padrão 7).' },
  de: { type: 'string', description: 'Início AAAA-MM-DD (usa junto com ate).' },
  ate: { type: 'string', description: 'Fim AAAA-MM-DD.' },
  produto: { type: 'string', description: 'Nome do produto/dash (ver listar_produtos). Vazio = todos.' },
};
const periodoQuery = (a: Record<string, unknown>) => ({
  ...(a.de && a.ate ? { from: a.de, to: a.ate } : { days: Number(a.dias) || 7 }), ...(a.produto ? { product_id: a.produto } : {}),
});

/** Ferramentas do agente geral (produtos, resumo, campanhas, contas livres, fila do dia), com o login de quem chama. */
const DO_AGENTE: FerramentaMcp[] = FERRAMENTAS_LEITURA.map((f) => ({
  name: f.nome, description: f.descricao, inputSchema: f.parametros as unknown as Record<string, unknown>,
  rodar: (a, user) => f.rodar(a, ctxDe(user)),
}));

const ATALHOS: FerramentaMcp[] = [
  {
    name: 'criativos_que_vendem',
    description: 'Ranking dos criativos (vídeos/anúncios) por venda REAL no período: vendas, faturamento, gasto, CPA, ROAS, tendência (cansando) e variações em teste.',
    inputSchema: { type: 'object', properties: PERIODO },
    rodar: async (a, u) => chamar(u, 'GET', '/api/creatives', periodoQuery(a)),
  },
  {
    name: 'lucro_por_recorte',
    description: 'Lucro por PAÍS, estado, aparelho, hora, dia da semana, idade e sexo (gasto do Google + venda real). Use para saber quais países vendem. Gasta até 4 operações do Google por conta (guardado por dia).',
    inputSchema: { type: 'object', properties: PERIODO },
    rodar: async (a, u) => chamar(u, 'GET', '/api/dashboard/recortes', periodoQuery(a)),
  },
  {
    name: 'lucro_por_pagina',
    description: 'Lucro por página de destino (domínio): visitas, checkouts, vendas, receita, gasto, lucro, conversão.',
    inputSchema: { type: 'object', properties: PERIODO },
    rodar: async (a, u) => chamar(u, 'GET', '/api/dashboard/paginas', periodoQuery(a)),
  },
  {
    name: 'metricas_gerais',
    description: 'Números do Dash Geral (ou de um produto): faturamento, gasto, lucro, ROAS, ROI, vendas, reembolsos, por dia.',
    inputSchema: { type: 'object', properties: PERIODO },
    rodar: async (a, u) => chamar(u, 'GET', '/api/dashboard/metrics', periodoQuery(a)),
  },
  {
    name: 'criar_ga4_tag_manager',
    description: 'Configura o rastreamento de um produto do jeito do painel ("Criar a TAG"): 1) gera e publica GA4 + Tag Manager (se ainda não existe; 1 a 3 minutos); 2) cria nas contas do Google ligadas ao produto a tag NATIVA de compra + META COMPRA e o modelo de UTM. Use previa=true primeiro para mostrar o que vai mudar nas contas.',
    inputSchema: { type: 'object', properties: {
      produto: { type: 'string', description: 'Produto/dash (ver listar_produtos).' },
      previa: { type: 'boolean', description: 'true = só mostra o que faria nas contas, sem mudar nada.' },
    }, required: ['produto'] },
    rodar: async (a, u) => {
      const produto = String(a.produto || '').trim();
      if (!produto) throw new Error('Diga o produto.');
      if (a.previa) return chamar(u, 'GET', '/api/products/configurar-google', { product_id: produto, previa: 1 });
      // Igual à tela "Criar a TAG": só gera GA4 + Tag Manager se o produto ainda não tem (não cria outro em cima).
      const cfg = JSON.parse(await chamar(u, 'GET', '/api/products/config', { product_id: produto })) as { gtm?: unknown };
      const script = cfg.gtm ? 'GA4 e Tag Manager já existem: mantidos.' : await chamar(u, 'POST', '/api/products/gerar-script', undefined, { product: produto });
      const google = await chamar(u, 'POST', '/api/products/configurar-google', undefined, { product: produto });
      return { ga4_e_tag_manager: script, contas_google: google };
    },
  },
  {
    name: 'painel_rotas',
    description: `Catálogo de TUDO que o painel TrueTrack faz (${CATALOGO.length} rotas): GA4, Tag Manager, tags e conversões, UTMs, links, funis, vendas, reembolsos, gestores, recuperação, TikTok, Meta, Vturb, checkouts etc. Busque por palavra e depois use painel_ler (GET) ou painel_acao (POST/PATCH/DELETE). Parâmetros comuns: product_id, from/to (AAAA-MM-DD), days.`,
    inputSchema: { type: 'object', properties: { busca: { type: 'string', description: 'Palavra no caminho ou na descrição (ex.: ga4, gtm, tag, utm, funil, vendas). Vazio = lista tudo.' } } },
    rodar: async (a) => {
      const t = String(a.busca || '').toLowerCase();
      const lista = CATALOGO.filter((r) => !BLOQUEADAS.some((re) => re.test(r.rota)))
        .filter((r) => !t || r.rota.toLowerCase().includes(t) || r.para.toLowerCase().includes(t));
      return { total: lista.length, rotas: lista };
    },
  },
  {
    name: 'painel_ler',
    description: 'Lê qualquer tela do painel (GET), com o login de quem chama. Nunca muda nada. Ex.: rota "/api/ga4", "/api/dashboard/utms", "/api/conversoes/comparativo". Use painel_rotas para achar a rota e os parâmetros.',
    inputSchema: { type: 'object', properties: {
      rota: { type: 'string', description: 'Caminho começando com /api/.' },
      parametros: { type: 'object', description: 'Parâmetros da URL (ex.: {"product_id":"PD16-FREQUENCIA","days":7}).' },
    }, required: ['rota'] },
    rodar: async (a, u) => chamar(u, 'GET', String(a.rota), (a.parametros || {}) as Record<string, unknown>),
  },
  {
    name: 'painel_acao',
    description: 'Executa qualquer AÇÃO do painel que muda algo (configurar GA4/Tag Manager/tag, pausar, orçamento, funil, gestores etc.), com o login de quem chama. Acesso total da equipe: roda direto. Se a rota tiver prévia (GET da mesma rota, ou corpo com "previa": true / "validar": true), mostre a prévia antes. Em ação que apaga, pausa ou mexe em dinheiro, diga ao usuário o que vai mudar e espere o "sim". Para subir campanha use preparar_subida.',
    inputSchema: { type: 'object', properties: {
      rota: { type: 'string' }, metodo: { type: 'string', enum: ['POST', 'PATCH', 'PUT', 'DELETE'] },
      parametros: { type: 'object', description: 'Parâmetros da URL, se a rota usar.' }, corpo: { type: 'object', description: 'Corpo JSON da ação.' },
      resumo: { type: 'string', description: 'Em uma frase, o que a ação faz (vai para o histórico).' },
    }, required: ['rota', 'metodo', 'resumo'] },
    rodar: async (a, u) => {
      const metodo = String(a.metodo || '').toUpperCase();
      const rota = validarRota(String(a.rota), metodo);
      await tabelaAcoes();
      await d1Query('INSERT INTO upfiy_mcp_acoes (user_id, status, metodo, rota, query, corpo) VALUES (?, ?, ?, ?, ?, ?)',
        [u.id, 'executando', metodo, rota, JSON.stringify(a.parametros || {}), JSON.stringify({ resumo: a.resumo, corpo: a.corpo ?? null })]);
      const id = Number((await d1Query('SELECT MAX(id) AS id FROM upfiy_mcp_acoes WHERE user_id = ?', [u.id]))[0]?.id);
      try {
        const r = await chamar(u, metodo, rota, (a.parametros || {}) as Record<string, unknown>, a.corpo === undefined ? undefined : a.corpo);
        await d1Query("UPDATE upfiy_mcp_acoes SET status = 'feito', resultado = ? WHERE id = ?", [r.slice(0, 4000), id]);
        return r;
      } catch (e) {
        await d1Query("UPDATE upfiy_mcp_acoes SET status = 'erro', resultado = ? WHERE id = ?", [String(e instanceof Error ? e.message : e).slice(0, 4000), id]);
        throw e;
      }
    },
  },
];

export const FERRAMENTAS_PAINEL: FerramentaMcp[] = [...DO_AGENTE, ...ATALHOS];
