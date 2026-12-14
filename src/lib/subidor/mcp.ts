/**
 * Conector MCP do Subidor (JSON-RPC do protocolo MCP, transporte HTTP simples: um POST, uma resposta JSON).
 * Leitura (contas, campanhas, estrutura) e subida em dois passos: preparar_subida (prévia validada no Google) e confirmar_subida.
 */
import type { SessionUser } from '../session';
import { contasParaSubida, campanhasDaConta, estruturaDaCampanha, type ContaSubida } from './leitura';
import { prepararSubida, confirmarSubida, MAX_CONTAS, type PedidoSubida } from './subida';
import { MERCADOS } from '../mercados';
import { FORMATOS } from './formatos';
import { FERRAMENTAS_PAINEL } from './mcp-painel';

type Json = Record<string, unknown>;
type Ferramenta = { name: string; description: string; inputSchema: Json; rodar: (args: Json, user: SessionUser) => Promise<unknown> };

const PROTOCOLO = '2025-06-18';
const real = (n: number) => Math.round(n);

function acharConta(contas: ContaSubida[], ref: unknown): ContaSubida {
  const t = String(ref ?? '').trim().toLowerCase();
  const num = t.replace(/\D/g, '');
  const c = contas.find((x) => (num.length === 10 && x.customerId === num) || x.nome.toLowerCase() === t)
    || contas.find((x) => x.nome.toLowerCase().includes(t));
  if (!t || !c) throw new Error(`Conta "${ref}" não encontrada. Use a ferramenta contas para ver os nomes.`);
  return c;
}

const resumoConta = (c: ContaSubida) => ({
  conta: c.nome, id: c.customerId, status: c.status, grupo: c.grupo, ofertas: c.ofertas, campanhasAtivas: c.campAtivas,
  tagNativa: c.temTagNativa, dominios: c.dominios, problemas: c.problemas, gestor: c.gestor,
  hoje: { gasto: real(c.resultado.hoje.gasto), vendas: c.resultado.hoje.vendas, lucro: real(c.resultado.hoje.lucro) },
  d7: { gasto: real(c.resultado.d7.gasto), vendas: c.resultado.d7.vendas, faturamento: real(c.resultado.d7.faturamento),
    lucro: real(c.resultado.d7.lucro), roi: c.resultado.d7.roi == null ? null : +c.resultado.d7.roi.toFixed(2) },
});

const PROPRIAS: Ferramenta[] = [
  {
    name: 'contas',
    description: 'Lista as contas do Google Ads do TrueTrack com status (rodando, livre, suspensa, sem_login), ofertas, domínio, tag nativa, gasto, vendas, lucro e ROI (hoje e 7 dias). Valores na moeda da conta. Use para escolher onde subir.',
    inputSchema: { type: 'object', properties: {
      status: { type: 'string', enum: ['rodando', 'livre', 'suspensa', 'sem_login', 'todas'], description: 'Padrão: todas menos suspensa e sem_login.' },
      oferta: { type: 'string', description: 'Filtra pelo nome da oferta/produto (parte do texto).' },
    } },
    rodar: async (a) => {
      const st = String(a.status || '');
      const of = String(a.oferta || '').toLowerCase();
      const lista = (await contasParaSubida())
        .filter((c) => (st === 'todas' ? true : st ? c.status === st : c.status === 'rodando' || c.status === 'livre'))
        .filter((c) => !of || c.ofertas.some((o) => o.toLowerCase().includes(of)))
        .sort((x, y) => y.resultado.d7.gasto - x.resultado.d7.gasto);
      return { total: lista.length, contas: lista.map(resumoConta) };
    },
  },
  {
    name: 'campanhas_da_conta',
    description: 'Campanhas de uma conta (nome, status, lance, orçamento, gasto hoje e 7 dias). Aceita o nome da conta (ex.: PF560) ou o id de 10 dígitos.',
    inputSchema: { type: 'object', properties: { conta: { type: 'string' } }, required: ['conta'] },
    rodar: async (a) => {
      const c = acharConta(await contasParaSubida(), a.conta);
      return { conta: c.nome, id: c.customerId, campanhas: await campanhasDaConta(c.customerId) };
    },
  },
  {
    name: 'estrutura_da_campanha',
    description: 'Estrutura completa de uma campanha lida ao vivo no Google: grupos, anúncios, vídeos, URL final, UTM, nome da empresa e meta personalizada. Gasta poucas operações da cota do Google: use só quando precisar do detalhe.',
    inputSchema: { type: 'object', properties: { conta: { type: 'string' }, campanha_id: { type: 'string' } }, required: ['conta', 'campanha_id'] },
    rodar: async (a) => {
      const c = acharConta(await contasParaSubida(), a.conta);
      const id = String(a.campanha_id || '').replace(/\D/g, '');
      if (!id) throw new Error('campanha_id inválido.');
      return estruturaDaCampanha(c.customerId, id);
    },
  },
  {
    name: 'modelos_de_campanha',
    description: 'Modelos de campanha que o time sobe (cópia igual, 1-1-N, Megazord, teste de qualificação, validação): quando usar, o que precisa e o lance. Use ANTES de subir para perguntar ao usuário qual modelo ele quer.',
    inputSchema: { type: 'object', properties: {} },
    rodar: async () => ({
      modelos: FORMATOS,
      regras_da_casa: [
        'Meta: sempre a tag NATIVE + META COMPRA (meta personalizada, única selecionável). O conector cria se faltar.',
        'Campanha nasce PAUSADA, a menos que o usuário peça ativa. Início pode ser agendado (ex.: amanhã 00:00).',
        'UTM: utm_source de cada anúncio sai {PF}-{VIDEO}-{TIPO} (TIPO = MAX ou CPA): é o que marca qual criativo vendeu.',
        'Mesmo domínio que a conta já usa. Em outra conta, logo e títulos saem levemente diferentes do modelo.',
        'Depois de criar, o grupo do WhatsApp recebe o aviso completo.',
      ],
      perguntar_ao_usuario: ['modelo', 'oferta/produto', 'campanha modelo (ou deixar eu achar a melhor da oferta)', 'contas (ou usar contas_livres)', 'vídeos', 'orçamento por dia', 'MAX ou CPA (+ CPA alvo)', 'mercado/país', 'pausada ou ativa', 'início'],
    }),
  },
  {
    name: 'preparar_subida',
    description: `PASSO 1 de 2 para subir campanha no Google Ads. Copia uma campanha modelo (que já roda) para até ${MAX_CONTAS} contas, com a tag nativa + META COMPRA como única meta. NÃO cria nada: monta a prévia e pede ao Google para validar cada conta. Mostre a prévia inteira ao usuário (contas, orçamento, lance, ativa/pausada, página, domínio, problemas) e só chame confirmar_subida se ele responder "confirmo". Para achar a campanha modelo use campanhas_da_conta.`,
    inputSchema: { type: 'object', properties: {
      modelo_conta: { type: 'string', description: 'Conta da campanha modelo (nome ou id).' },
      modelo_campanha_id: { type: 'string', description: 'Id da campanha modelo.' },
      contas: { type: 'array', items: { type: 'string' }, description: 'Contas de destino (nome ou id). Pode ser a própria conta modelo.' },
      nome: { type: 'string', description: 'Nome da campanha nova. Com várias contas, o nome da conta é acrescentado no fim.' },
      orcamento: { type: 'number', description: 'Orçamento por dia na moeda da conta. Padrão: igual ao modelo.' },
      lance: { type: 'string', enum: ['MAX', 'CPA'], description: 'MAX = maximizar conversões sem alvo; CPA = com CPA alvo. Padrão: igual ao modelo.' },
      cpa: { type: 'number', description: 'CPA alvo (obrigatório se lance = CPA).' },
      ativar: { type: 'boolean', description: 'true = nasce ATIVA. Padrão false (PAUSADA). Só true se o usuário pedir.' },
      inicio: { type: 'string', description: 'Início "AAAA-MM-DD HH:MM:SS" no fuso da conta. Ex.: começar amanhã 00:00.' },
      formato: { type: 'string', enum: Object.keys(FORMATOS), description: 'Modelo de campanha do time (ver modelos_de_campanha). Padrão: igual.' },
      anuncios_por_grupo: { type: 'number', description: 'Só Megazord: anúncios por grupo (padrão 2).' },
      estrutura: { type: 'object', description: 'Só formato "livre": {"grupos":[{"de":0,"nome":"G01","anuncios":[{"de":0,"link":"https://youtu.be/...","nome":"V01"}]}]}. "de" = índice do grupo/anúncio do modelo que serve de molde (textos, público). Até 20 grupos × 30 anúncios.' },
      locais: { type: 'object', description: 'Local e idioma livres (troca os do modelo; ignorado se mandar mercado). {"paises":["Brasil"],"excluir":[],"idiomas":["Português"]} ou {"mundo":true,"excluir":["BR","US","NI","VE"],"idiomas":["es"]}. Aceita nome, código ou id do Google.', properties: {
        paises: { type: 'array', items: { type: 'string' } }, excluir: { type: 'array', items: { type: 'string' } }, idiomas: { type: 'array', items: { type: 'string' } }, mundo: { type: 'boolean' } } },
      textos: { type: 'object', description: 'Textos escritos por quem sobe (trocam os do modelo em todos os anúncios). Até 5 de cada.', properties: {
        titulos: { type: 'array', items: { type: 'string' }, description: 'Até 30 caracteres cada.' }, titulos_longos: { type: 'array', items: { type: 'string' }, description: 'Até 90.' },
        descricoes: { type: 'array', items: { type: 'string' }, description: 'Até 90.' }, empresa: { type: 'string', description: 'Nome da empresa, até 25.' } } },
      logo_url: { type: 'string', description: 'Link https de uma imagem para o logo (no lugar do logo do modelo / do logo por IA).' },
      variar: { type: 'boolean', description: 'false = textos e logo 100% iguais ao modelo mesmo em outra conta.' },
      videos: { type: 'array', items: { type: 'string' }, description: 'Links do YouTube ("link | nome"). 1-1-N/Megazord: o lote vai em cada conta; teste/validação: o lote é dividido entre as contas; igual: um por vídeo do modelo, mesma ordem.' },
      url_final: { type: 'string', description: 'Página de destino nova (https). Padrão: a do modelo.' },
      mercado: { type: 'string', enum: MERCADOS.map((m) => m.codigo), description: 'Trocar país e idioma (traduz os textos).' },
      produto: { type: 'string', description: 'Oferta/produto do TrueTrack. Padrão: o da campanha modelo.' },
      gestor: { type: 'string', description: 'Nome do gestor no aviso do grupo. Padrão: quem está subindo.' },
    }, required: ['modelo_conta', 'modelo_campanha_id', 'contas', 'nome'] },
    rodar: (a, user) => prepararSubida(a as unknown as PedidoSubida, user),
  },
  {
    name: 'confirmar_subida',
    description: 'PASSO 2 de 2: cria DE VERDADE as campanhas de um plano de preparar_subida. Só chame depois que o usuário respondeu "confirmo" para aquela prévia. Cria conta por conta, garante a tag nativa + META COMPRA e avisa o grupo do WhatsApp. O plano vale 30 minutos e só pode ser usado uma vez.',
    inputSchema: { type: 'object', properties: { plano_id: { type: 'number' } }, required: ['plano_id'] },
    rodar: (a, user) => {
      const id = Number(a.plano_id);
      if (!(id > 0)) throw new Error('plano_id inválido.');
      return confirmarSubida(id, user);
    },
  },
];

const FERRAMENTAS: Ferramenta[] = [...PROPRIAS, ...FERRAMENTAS_PAINEL.filter((f) => !PROPRIAS.some((p) => p.name === f.name))];

const ok = (id: unknown, result: unknown) => ({ jsonrpc: '2.0', id, result });
const erro = (id: unknown, code: number, message: string) => ({ jsonrpc: '2.0', id, error: { code, message } });

/** Responde uma mensagem JSON-RPC. Notificação (sem id) devolve null = HTTP 202 sem corpo. */
export async function responderMcp(msg: Json, user: SessionUser): Promise<Json | null> {
  const { id, method } = msg;
  const params = (msg.params || {}) as Json;
  if (id === undefined || id === null) return null;
  switch (method) {
    case 'initialize':
      return ok(id, {
        protocolVersion: typeof params.protocolVersion === 'string' ? params.protocolVersion : PROTOCOLO,
        capabilities: { tools: {} },
        serverInfo: { name: 'truetrack-painel', version: '2.0.0' },
        instructions: 'Conector do painel TrueTrack inteiro (acesso total da equipe). Responda em português do Brasil, curto. Métricas: metricas_gerais, resumo_produto, campanhas, criativos_que_vendem, lucro_por_recorte (país), lucro_por_pagina. GA4 + Tag Manager + tag de compra: criar_ga4_tag_manager (prévia antes). Qualquer outra tela: painel_rotas -> painel_ler. Qualquer ação: painel_acao. Subir campanha: pergunte o modelo (modelos_de_campanha), a oferta, contas (contas/contas_livres), vídeos, orçamento, lance, mercado; ache a campanha modelo (campanhas_da_conta), rode preparar_subida, mostre a prévia (contas, nomes, grupos e anúncios, orçamento, início) e só chame confirmar_subida depois de o usuário dizer "confirmo".',
      });
    case 'ping':
      return ok(id, {});
    case 'tools/list':
      return ok(id, { tools: FERRAMENTAS.map(({ name, description, inputSchema }) => ({ name, description, inputSchema })) });
    case 'tools/call': {
      const f = FERRAMENTAS.find((x) => x.name === params.name);
      if (!f) return erro(id, -32602, `Ferramenta desconhecida: ${String(params.name)}`);
      try {
        const r = await f.rodar((params.arguments || {}) as Json, user);
        return ok(id, { content: [{ type: 'text', text: typeof r === 'string' ? r : JSON.stringify(r) }] });
      } catch (e) {
        return ok(id, { isError: true, content: [{ type: 'text', text: e instanceof Error ? e.message : String(e) }] });
      }
    }
    default:
      return erro(id, -32601, `Método não suportado: ${String(method)}`);
  }
}
