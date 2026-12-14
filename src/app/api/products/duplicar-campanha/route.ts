import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/supabase';
import { d1Query } from '@/lib/d1';
import { acharProduto, lerProduto } from '@/lib/produtos';
import { hierarquiaDeContas, nomeComPrincipal, papelDaConta } from '@/lib/hierarquia-contas';
import { textoCampanhaCriada, textoCampanhaCompleta } from '@/lib/aviso-campanha';
import { conferirCampanhaNova } from '@/lib/aviso-campanha-conferencia';
import { definirPrincipalDaConta, contaEstaSuspensa, RISCO_CONTA_SUSPENSA, sincronizarCampanhasDaConta } from '@/lib/google-ads-d1';
import { findConnectedAccount, listConnectedAccounts, listLiveAccounts, gaqlForAccount, listConversionActions } from '@/lib/google-ads-d1';
import { garantirTagNativa, lerTagNativa, estadoTagNativa, NOME_META_COMPRA } from '@/lib/tag-nativa';
import { youtubeId } from '@/lib/google-ads-teste';
import { lerModeloPesquisa, criarPesquisa, tipoDaCampanha } from '@/lib/google-ads-pesquisa';
import { avisarGrupo } from '@/lib/wa-bridge';
import { corpoPesquisa, corpoCompleto, compararCorpos, type Corpo } from '@/lib/corpo-campanha';
import { lerModeloCompleto, prepararCopia, criarCopiaCompleta, videosDaCampanha, modeloParaTeste, type ModeloCompleto } from '@/lib/google-ads-copia';
import { achaMercado } from '@/lib/mercados';
import { conferirPais, trocarMercado, traduzirTextos, variarTextos, aplicarTextosLivres, logoDoLink } from '@/lib/traduzir-campanha';
import { gerarLogoIA } from '@/lib/gerar-logo';
import { lerLocais, aplicarLocais, locaisDoModelo, estruturaDoModelo, aplicarEstrutura } from '@/lib/ajustes-copia';
import { nomePais, nomeIdioma } from '@/lib/locais-google';

/** OUTRO MERCADO (opcional, só Demand Gen): troca país e idioma da cópia e, salvo traduzir:false, traduz os textos com a IA. Devolve os avisos. */
async function aplicarMercado(modelo: ModeloCompleto, destino: any, b: any): Promise<string[]> {
  const mercado = achaMercado(b.mercado);
  if (!mercado) return [];
  await conferirPais(destino, mercado);
  trocarMercado(modelo, mercado);
  const avisos = [`Mercado trocado para ${mercado.rotulo}: local = ${mercado.rotulo}, idioma = ${mercado.idiomaNome}.`];
  if (b.traduzir !== false) avisos.push(...(await traduzirTextos(modelo, mercado)));
  else avisos.push('Os textos ficaram no idioma original (tradução desligada).');
  return avisos;
}

// "Duplicar campanha": 1 clique pra clonar uma campanha que já performa — mesmo lance, orçamento, segmentação e anúncio.
// Nasce PAUSADA por padrão: ninguém duplica e sai gastando sem revisar antes.
//
// Tipos que duplicam hoje:  Demand Gen (com os MESMOS vídeos)  e  Pesquisa (grupos, palavras-chave e anúncios de texto).
// Os outros (Performance Max, Display, Vídeo, Shopping…) ficam em espera: aparecem na lista, desativados, com o motivo.
//
// Pode criar em OUTRA conta conectada (para_customer_id): é assim que se repõe uma campanha vencedora quando a conta cai.
// Coisas que são da conta de origem (público, logo, listas compartilhadas) não vão junto — a resposta avisa o que ficou de fora.
// Se a conta de destino ainda não tem a tag nativa de compra + META COMPRA, dá pra criar no mesmo clique (criar_tag: true).
// A "TAG TrueTrack - Compra" não é mais criada (decisão do dono, 16/11/2026).
// validar: true → o Google só CONFERE a criação (nada é criado); serve pra testar sem gastar nem mexer na conta.
export const maxDuration = 120;
const lerTags = (v: unknown): string[] => { try { const l = JSON.parse(String(v || '[]')); return Array.isArray(l) ? l.map(String) : []; } catch { return []; } };

const TIPOS: Record<string, { rotulo: string; suportada: boolean; motivo?: string }> = {
  DEMAND_GEN: { rotulo: 'Demand Gen', suportada: true },
  SEARCH: { rotulo: 'Pesquisa', suportada: true },
  PERFORMANCE_MAX: { rotulo: 'Performance Max', suportada: false, motivo: 'em espera: precisa reenviar as imagens e os grupos de recursos para a outra conta' },
  DISPLAY: { rotulo: 'Display', suportada: false, motivo: 'em espera: precisa reenviar as imagens para a outra conta' },
  VIDEO: { rotulo: 'Vídeo', suportada: false, motivo: 'em espera' },
  SHOPPING: { rotulo: 'Shopping', suportada: false, motivo: 'depende do Merchant Center ligado à conta' },
  MULTI_CHANNEL: { rotulo: 'App', suportada: false, motivo: 'depende do app vinculado à conta' },
};
const infoTipo = (t: string) => TIPOS[t] || { rotulo: t, suportada: false, motivo: 'tipo ainda não suportado' };

// Busca automática (conta que o painel nunca leu): cada conta é tentada no máximo uma vez a cada 30 min. Sem isso, conta com o login
// recusado ou sem nenhuma campanha seria consultada no Google toda vez que alguém abrisse a tela.
const tentouBusca = new Map<string, number>();
const ESPERA_BUSCA_MS = 30 * 60_000;

export async function GET(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const sp = new URL(request.url).searchParams;

  // ?tag_conta=<id>: as conversões que essa conta JÁ TEM (do Google, ao vivo) e se a NOSSA TAG existe. Uma conta nova sem a nossa
  // não devolve as vendas ao Google, e a campanha duplicada nela não otimiza: por isso a tela mostra isto antes de criar.
  const tagConta = sp.get('tag_conta');
  if (tagConta) {
    const acc = await findConnectedAccount(String(tagConta).replace(/\D/g, ''));
    if (!acc) return NextResponse.json({ error: 'Conta não conectada.' }, { status: 404 });
    try {
      // "nossa" = a conta já tem a tag NATIVA de compra + META COMPRA (não é mais a TAG TrueTrack).
      const [acoes, s] = await Promise.all([listConversionActions(acc), lerTagNativa(acc)]);
      const vivas = acoes.filter((a: any) => a.status === 'ENABLED');
      return NextResponse.json({
        conta: acc.label || acc.customerId,
        acoes: vivas.map((a: any) => ({ id: String(a.id), nome: String(a.name), categoria: String(a.category), tipo: String(a.type), principal: !!a.primary, nossa: s.pronto && String(a.id) === s.tagId, foraDoPadrao: false })),
        nossa: s.pronto, regra: s.pronto ? 'existente' : 'principal',
        motivo: s.pronto ? `Tag nativa "${s.tagNome}" com a meta "${s.metaNome}": será reaproveitada.` : s.tagNome ? `Tag nativa "${s.tagNome}" sem META COMPRA: a meta é criada só com ela.` : 'Sem tag nativa de compra: cria "PFxxx - AUTO" + META COMPRA.',
        foraDoPadrao: false,
      });
    } catch (e) {
      return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 400 });
    }
  }

  const produto = await acharProduto(lerProduto(sp));
  if (!produto) return NextResponse.json({ error: 'Produto não encontrado.' }, { status: 404 });

  // Campanhas ligadas ao produto (por campanha ou por etiqueta da conta), de qualquer tipo — as não suportadas vão marcadas.
  const META_SQL = "SELECT customer_id, campaign_id, name, status, budget, account_label, channel_type FROM upfiy_campaign_meta WHERE status IN ('ENABLED','PAUSED') ORDER BY updated_at DESC";
  const [contas, todasConectadas, suspensasRows, metaLida, ligadas, todasAsContas, comProdutoRows] = await Promise.all([
    listLiveAccounts(),
    listConnectedAccounts(),
    d1Query("SELECT customer_id FROM ads_account_status WHERE account_status IN ('SUSPENDED','CANCELED','CLOSED')"),
    d1Query(META_SQL),
    d1Query('SELECT customer_id, campaign_id FROM upfiy_campaign_settings WHERE product_name = ?', [produto.name]),
    d1Query('SELECT customer_id, conversion_action_id, gestor_id, label, login_customer_id, google_email, (refresh_token IS NOT NULL) AS com_token FROM google_ads_accounts'),
    d1Query("SELECT DISTINCT customer_id FROM upfiy_campaign_settings WHERE COALESCE(product_name, '') != ''"),
  ]);
  let meta = metaLida;
  // Só o rótulo: a subconta leva a principal na frente ("PF100 › C1-PF100"), para saber em qual conta está criando.
  const hierarquia = hierarquiaDeContas(todasAsContas);
  const rotuloDaConta = (cid: unknown, nome: unknown) => nomeComPrincipal(String(nome), papelDaConta(hierarquia, cid));
  const tags = todasAsContas.filter((t) => Number(t.com_token) === 1);
  const temTag = await estadoTagNativa(contas as any[]); // tag nativa + META COMPRA (leitura guardada; sem leitura = cria/confere ao duplicar)
  const gestorDaConta = new Map(tags.map((t) => [String(t.customer_id), t.gestor_id != null ? String(t.gestor_id) : '']));
  const gestores = (await d1Query('SELECT id, nome FROM upfiy_gestores WHERE ativo = 1 ORDER BY nome').catch(() => [] as any[])).map((g) => ({ id: String(g.id), nome: String(g.nome) }));
  const contasDoProduto = new Set((contas as any[]).filter((a) => lerTags(a.products).some((t) => t.toLowerCase() === produto.name.toLowerCase())).map((a) => a.customerId));
  const campDoProduto = new Set(ligadas.map((l) => `${l.customer_id}:${l.campaign_id}`));
  for (const l of ligadas) contasDoProduto.add(String(l.customer_id));
  const vivas = new Set((contas as any[]).map((a) => a.customerId));
  // Conta SUSPENSA não serve de origem: copiar a campanha de uma conta que caiu para outra conta é o que o Google trata como
  // contornar a suspensão, e costuma derrubar a conta nova. As campanhas dela não entram na lista; a tela só diz quantas ficaram de fora.
  const suspensas = new Set(suspensasRows.map((r) => String(r.customer_id)));
  const conectadas = new Set((todasConectadas as any[]).map((a) => String(a.customerId)));
  // Conta SEM PRODUTO (sem etiqueta e sem campanha ligada a produto nenhum): é a conta que acabou de ser conectada. As campanhas dela
  // entram na lista de qualquer produto, para dar para duplicar logo depois de conectar; ao duplicar, a cópia já nasce ligada ao produto.
  const comProduto = new Set(comProdutoRows.map((r) => String(r.customer_id)));
  const semProduto = new Set((contas as any[]).filter((a) => !lerTags(a.products).length && !comProduto.has(String(a.customerId))).map((a) => String(a.customerId)));
  const doProduto = (m: any) => campDoProduto.has(`${m.customer_id}:${m.campaign_id}`) || contasDoProduto.has(String(m.customer_id)) || semProduto.has(String(m.customer_id));

  // BUSCA NO GOOGLE NA HORA. Sem pedir: só as contas que o painel NUNCA leu (acabaram de ser conectadas), para a campanha que já
  // existia no Google aparecer sem esperar o monitor. Com ?buscar=1 (botão da tela): todas as contas deste produto e as sem produto.
  const jaLidas = new Set(meta.map((m) => String(m.customer_id)));
  const pedirBusca = sp.get('buscar') === '1';
  const vivasAgora = (contas as any[]).filter((a) => !suspensas.has(String(a.customerId)));
  const esperou = (a: any, ms: number) => Date.now() - (tentouBusca.get(String(a.customerId)) || 0) > ms;
  const nuncaLida = (a: any) => !jaLidas.has(String(a.customerId));
  // As contas DESTE produto vêm primeiro e sempre (até 20; nova tentativa depois de 3 min): é delas que a pessoa quer duplicar.
  // Antes entravam misturadas com todas as outras nunca lidas, 8 por vez, e a conta do produto podia ficar para depois.
  const doProdutoNuncaLidas = vivasAgora.filter((a) => contasDoProduto.has(a.customerId) && nuncaLida(a) && esperou(a, 3 * 60_000)).slice(0, 20);
  const alvoBusca = pedirBusca
    ? vivasAgora.filter((a) => contasDoProduto.has(a.customerId) || semProduto.has(String(a.customerId))).sort((a, b) => Number(contasDoProduto.has(b.customerId)) - Number(contasDoProduto.has(a.customerId))).slice(0, 30)
    : [...doProdutoNuncaLidas, ...vivasAgora.filter((a) => !contasDoProduto.has(a.customerId) && nuncaLida(a) && esperou(a, ESPERA_BUSCA_MS)).slice(0, 8)];
  let busca: { contas: number; novas: number; erros: string[] } | null = null;
  if (alvoBusca.length) {
    busca = { contas: alvoBusca.length, novas: 0, erros: [] };
    let i = 0;
    await Promise.all(Array.from({ length: Math.min(4, alvoBusca.length) }, async () => {
      while (i < alvoBusca.length) {
        const acc = alvoBusca[i++];
        tentouBusca.set(String(acc.customerId), Date.now());
        try { busca!.novas += (await sincronizarCampanhasDaConta(acc)).novas; }
        catch (e) { busca!.erros.push(`${acc.label || acc.customerId}: ${e instanceof Error ? e.message.slice(0, 120) : String(e)}`); }
      }
    }));
    meta = await d1Query(META_SQL);
  }
  const ocultasPorSuspensao = meta.filter((m) => suspensas.has(String(m.customer_id)) && conectadas.has(String(m.customer_id)) && doProduto(m));
  const campanhas = meta
    .filter((m) => vivas.has(String(m.customer_id)) && !suspensas.has(String(m.customer_id)) && doProduto(m))
    .map((m) => {
      const t = infoTipo(String(m.channel_type));
      const contaSuspensa = suspensas.has(String(m.customer_id));
      return { customerId: String(m.customer_id), campaignId: String(m.campaign_id), nome: String(m.name), status: String(m.status), orcamento: Number(m.budget) || 0, conta: rotuloDaConta(m.customer_id, m.account_label || m.customer_id), tipo: String(m.channel_type), tipoRotulo: t.rotulo, suportada: t.suportada, motivo: t.motivo || null, contaSuspensa, semProduto: semProduto.has(String(m.customer_id)) };
    })
    .sort((a, b) => Number(b.suportada) - Number(a.suportada) || Number(a.contaSuspensa) - Number(b.contaSuspensa) || a.conta.localeCompare(b.conta) || a.nome.localeCompare(b.nome));
  // Contas vivas onde dá pra criar: as do produto primeiro, depois as outras (conta nova ainda sem nada ligado).
  const destinos = (contas as any[])
    .map((a) => ({ customerId: String(a.customerId), label: rotuloDaConta(a.customerId, a.label || a.customerId), doProduto: contasDoProduto.has(String(a.customerId)), temTag: temTag.get(String(a.customerId)) ?? false, gestorId: gestorDaConta.get(String(a.customerId)) || '' }))
    .sort((a, b) => Number(b.doProduto) - Number(a.doProduto) || a.label.localeCompare(b.label));
  return NextResponse.json({ produto: produto.name, campanhas, contas: destinos, gestores, suspensas: { campanhas: ocultasPorSuspensao.length, contas: new Set(ocultasPorSuspensao.map((m) => String(m.customer_id))).size }, busca });
}

/** Página de destino nova (opcional): vazia = mantém a da campanha original. */
function urlFinalPedida(b: any): string | null {
  const u = String(b.url_final || '').trim();
  if (!u) return null;
  if (!/^https?:\/\/[^\s]+\.[^\s]+$/i.test(u)) throw new Error('A página de destino precisa ser um link completo (https://…).');
  return u;
}

export async function POST(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const b = await request.json().catch(() => ({}));
  const produto = await acharProduto(String(b.product || ''));
  if (!produto) return NextResponse.json({ error: 'Produto não encontrado.' }, { status: 404 });
  const origem = await findConnectedAccount(String(b.customer_id || ''));
  if (!origem) return NextResponse.json({ error: 'Conta de origem não conectada.' }, { status: 404 });
  if (await contaEstaSuspensa(origem.customerId)) return NextResponse.json({ error: RISCO_CONTA_SUSPENSA }, { status: 400 });
  const paraId = String(b.para_customer_id || '').replace(/\D/g, '');
  const outraConta = !!paraId && paraId !== origem.customerId;
  const destino = outraConta ? await findConnectedAccount(paraId) : origem;
  if (!destino) return NextResponse.json({ error: 'Conta de destino não conectada.' }, { status: 404 });
  // Conta suspensa serve de origem (só leitura), mas não aceita criar nada: avisa antes de chamar o Google.
  const situacao = await d1Query("SELECT account_status FROM ads_account_status WHERE customer_id = ?", [destino.customerId]).catch(() => [] as any[]);
  if (['SUSPENDED', 'CANCELED', 'CLOSED'].includes(String(situacao[0]?.account_status || ''))) {
    return NextResponse.json({ error: `A conta de destino (${destino.label || destino.customerId}) está suspensa e não aceita campanhas novas. Escolha uma conta ativa em "Criar em qual conta".` }, { status: 400 });
  }
  const nome = String(b.nome || '').trim();
  if (nome.length < 4) return NextResponse.json({ error: 'Dê um nome pra campanha duplicada.' }, { status: 400 });
  const ativar = b.ativar === true; // padrão: nasce PAUSADA (diferente do "Novo teste", que já vem ativo por padrão)
  const validar = b.validar === true; // só conferir com o Google: não cria nada e não mexe na conta
  const previa = b.previa === true; // só mostra o corpo da campanha por dentro: não cria nada e não mexe na conta
  // "truetrack" na tela = tag NATIVA de compra + meta "META COMPRA" (a TAG TrueTrack não é mais criada: decisão do dono, 16/11/2026).
  // Escolher essa meta já garante (cria ou reaproveita) a tag nativa e a meta.
  const criarTag =(b.criar_tag === true || b.meta === 'truetrack' || b.principal === 'truetrack') && !validar && !previa;
  const campaignId = String(b.campaign_id || '');

  try {
    const tipo = await tipoDaCampanha(origem, campaignId);
    const t = infoTipo(tipo);
    if (!t.suportada) return NextResponse.json({ error: `Campanhas ${t.rotulo} ainda estão em espera para duplicar (${t.motivo || 'não suportado'}).` }, { status: 400 });
    if (b.mercado && (tipo !== 'DEMAND_GEN' || b.modo === 'teste')) return NextResponse.json({ error: 'Clonar para outro mercado por enquanto só funciona na cópia de campanhas Demand Gen.' }, { status: 400 });

    // A tag NATIVA + META COMPRA primeiro (cria ou reaproveita; liga as campanhas ativas à meta e desmarca as metas padrão de compra).
    // Se falhar, nada é criado. A TAG TrueTrack que já existir na conta não é tocada.
    let tag: { criada: boolean; primaria: boolean; motivo: string } | null = null;
    const avisos0: string[] = []; // avisos da preparação da conta (tag e meta), somados aos da campanha no fim
    let tagAcaoId: string | null = null; // a tag nativa da conta de destino (a meta personalizada da campanha usa ela)
    if (criarTag) {
      const g = await garantirTagNativa(destino);
      tagAcaoId = g.id;
      tag = { criada: g.criada || g.meta.criada, primaria: true, motivo: g.motivo };
      if (g.campanhas || g.desmarcadas) avisos0.push(`Conversão da conta: ${g.motivo}`);
    } else if (!validar && !previa) {
      const s = await lerTagNativa(destino).catch(() => null);
      if (s?.pronto && s.tagId) tagAcaoId = s.tagId;
    }

    // QUAL CONVERSÃO GUIA O LANCE DA CONTA (escolhida na tela): a tag nativa (META COMPRA, já resolvido acima: só ela fica no lance),
    // outra ação de compra da conta, ou deixar como está. "acao": a escolhida vira principal e as outras de compra viram secundárias.
    const principalEscolhida = String(b.principal || '');
    if (!validar && !previa && principalEscolhida === 'truetrack' && !tagAcaoId) {
      return NextResponse.json({ error: 'Não consegui criar/achar a tag nativa + META COMPRA nesta conta. Nada foi criado.' }, { status: 400 });
    }
    if (!validar && !previa && principalEscolhida === 'acao') {
      const idPrincipal = String(b.principal_acao_id || '').replace(/\D/g, '');
      if (!idPrincipal) return NextResponse.json({ error: 'Escolha qual ação de conversão fica principal.' }, { status: 400 });
      try {
        const p = await definirPrincipalDaConta(destino, idPrincipal);
        if (p.promovida || p.rebaixadas.length) avisos0.push(`Conversão principal da conta: "${p.nome}"${p.rebaixadas.length ? `. Viraram secundárias: ${p.rebaixadas.join(', ')}` : ''}. As campanhas desta conta passam a otimizar por ela.`);
      } catch (e) {
        return NextResponse.json({ error: 'Não consegui definir a conversão principal da conta: ' + (e instanceof Error ? e.message : String(e)) + ' Nada foi criado.' }, { status: 400 });
      }
    }

    let campaignIdNova = '', avisos: string[] = [], bidding = '', orcamento = 0, resumo = '', nomeOrigem = '';
    let metaAviso: string | null = null, localAviso: string | null = null, lanceAviso: string | null = null; // meta de conversão e país/idioma que entram no aviso do grupo
    let esperado: Corpo | null = null; // o que era para ser criado: depois a campanha nova é relida e comparada com isto
    if (tipo === 'SEARCH') {
      const modelo = await lerModeloPesquisa(origem, campaignId);
      esperado = corpoPesquisa(modelo);
      if (previa) return NextResponse.json({ ok: true, previa: true, tipo, corpo: esperado, avisos: modelo.ignorado, orcamento: modelo.orcamentoDia, urlFinal: modelo.grupos.flatMap((g) => g.anuncios).find((a) => a.finalUrls[0])?.finalUrls[0] || '' });
      const urlNova = urlFinalPedida(b);
      if (urlNova) { for (const g of modelo.grupos) for (const a of g.anuncios) a.finalUrls = [urlNova]; esperado = corpoPesquisa(modelo); }
      orcamento = b.orcamento ? Number(String(b.orcamento).replace(',', '.')) : modelo.orcamentoDia;
      if (!(orcamento > 0)) return NextResponse.json({ error: 'Orçamento por dia inválido.' }, { status: 400 });
      const r = await criarPesquisa(destino, modelo, { nome, orcamentoDia: orcamento, ativar }, { validateOnly: validar });
      campaignIdNova = r.campaignId; avisos = r.avisos; bidding = modelo.bidding; nomeOrigem = modelo.nome;
      resumo = `${r.grupos} grupo(s), ${r.palavras} palavra(s)-chave, ${r.anuncios} anúncio(s)`;
    } else {
      // DEMAND GEN: a campanha inteira — todos os grupos, o público de cada um, segmentação, lance e metas —, não só o primeiro grupo.
      // "Cópia igual": os mesmos anúncios (com vídeos trocados, se pedido). "Teste de criativos": a MESMA estrutura completa, e em cada
      // grupo um anúncio por vídeo novo (textos, logo e chamada do primeiro anúncio do grupo).
      const ehTeste = b.modo === 'teste';
      const lido = await lerModeloCompleto(origem, campaignId);
      const originais = videosDaCampanha(lido);
      if (!originais.length) return NextResponse.json({ error: 'Essa campanha não tem anúncio de vídeo Demand Gen pra duplicar — hoje só funciona com esse tipo.' }, { status: 400 });
      const inicial = prepararCopia(lido, !outraConta);
      const avisosMercadoPrevia = previa ? await aplicarMercado(inicial.modelo, destino, b) : [];
      if (previa) return NextResponse.json({ ok: true, previa: true, tipo, corpo: corpoCompleto(inicial.modelo), avisos: [...inicial.avisos, ...avisosMercadoPrevia], orcamento: lido.orcamentoDia, urlFinal: inicial.modelo.grupos[0]?.anuncios[0]?.finalUrls?.[0] || '', videos: originais.map((v) => ({ id: v.id, titulo: v.titulo, grupo: v.grupo, anuncio: v.anuncio })), videosFixos: true, estrutura: estruturaDoModelo(inicial.modelo), locais: locaisDoModelo(lido) });
      // Ajustes pedidos na tela: página de destino nova e/ou vídeos trocados (um link por vídeo da original, na mesma ordem: a estrutura fica igual).
      let videosNovos: { id: string; rotulo?: string }[] | null = null;
      let videosTeste: { id: string; rotulo: string }[] = [];
      // ESTRUTURA montada na tela (grupos que vão, grupos a mais e os anúncios de cada um): vale no lugar das listas de vídeos.
      const temEstrutura = !!b.estrutura && Array.isArray(b.estrutura.grupos);
      if (temEstrutura) { /* montada logo abaixo, em cima do molde preparado */ }
      else if (ehTeste) {
        const lista: unknown[] = Array.isArray(b.videos) ? b.videos : [];
        if (!lista.length) return NextResponse.json({ error: 'Cole pelo menos um vídeo do YouTube para o teste de criativos.' }, { status: 400 });
        if (lista.length > 20) return NextResponse.json({ error: 'No máximo 20 vídeos por campanha.' }, { status: 400 });
        videosTeste = lista.map((x, i) => {
          const [lk, nomeC] = String(x).split(/\s*[|;]\s*/); // "link | nome do criativo"
          const id = youtubeId(lk || '');
          if (!id) throw new Error(`Link de vídeo inválido: "${String(lk || x).slice(0, 60)}" (use o link do YouTube ou o código do vídeo).`);
          return { id, rotulo: (nomeC || '').trim().slice(0, 60) || originais.find((v) => v.id === id)?.titulo || `V${i + 1}` };
        });
      } else if (Array.isArray(b.videos) && b.videos.length) {
        if (b.videos.length !== originais.length) return NextResponse.json({ error: `A lista de vídeos precisa ter ${originais.length} linha(s) — uma por vídeo da campanha original, na mesma ordem — para a cópia manter os ${lido.grupos.length} grupo(s) e todos os anúncios.` }, { status: 400 });
        videosNovos = b.videos.map((x: unknown, i: number) => {
          const [lk, nomeC] = String(x).split(/\s*[|;]\s*/);
          const id = youtubeId(lk || '');
          if (!id) throw new Error(`Link de vídeo inválido: "${String(lk || x).slice(0, 60)}" (use o link do YouTube ou o código do vídeo).`);
          return { id, rotulo: (nomeC || '').trim().slice(0, 60) || (originais[i].id === id ? originais[i].titulo : undefined) };
        });
      }
      const preparado = prepararCopia(lido, !outraConta, { urlFinal: urlFinalPedida(b), videos: videosNovos });
      const av = preparado.avisos;
      let modelo: ModeloCompleto;
      if (temEstrutura) { const e = aplicarEstrutura(preparado.modelo, b.estrutura); modelo = e.modelo; av.push(...e.avisos); }
      else modelo = ehTeste ? modeloParaTeste(preparado.modelo, videosTeste) : preparado.modelo;
      av.push(...(await aplicarMercado(modelo, destino, b)));
      // Variação leve de título/nome (IA), pedida na tela ou pelo agente — pra não repetir o anúncio 100% igual em outra conta.
      if (b.variar_textos === true && !validar) {
        av.push(...(await variarTextos(modelo).catch((e) => [`Não consegui variar os textos com a IA: ${e instanceof Error ? e.message : String(e)} — os textos ficaram como o original.`])));
      }
      // Textos escritos por quem sobe (Subidor/MCP): mandam mais que a variação da IA.
      av.push(...aplicarTextosLivres(modelo, b.textos));
      // LOCAL E IDIOMA escolhidos na tela (sem "outro mercado"): entram no lugar dos da original.
      const locais = b.mercado ? null : lerLocais(b.locais);
      if (locais) {
        aplicarLocais(modelo, locais);
        av.push(`Local e idioma definidos no painel: ${locais.paises.map(nomePais).join(', ')}${locais.excluir.length ? ` (excluídos: ${locais.excluir.map(nomePais).join(', ')})` : ''} · ${locais.idiomas.length ? locais.idiomas.map(nomeIdioma).join(', ') : 'todos os idiomas'}.`);
      }

      // META DE CONVERSÃO da campanha nova (escolhida na tela):
      //   truetrack = "META COMPRA" só com a tag nativa · acao = meta personalizada com uma ação da própria conta ·
      //   padrao = metas padrão da conta · (sem escolha) = como a original, se a conta tiver a tag nativa + META COMPRA.
      let acaoDaMeta: string | null = tagAcaoId;
      const metaEscolhida = String(b.meta || '');
      if (metaEscolhida === 'padrao') modelo.metaPersonalizada = null;
      else if (metaEscolhida === 'truetrack') {
        if (!validar && !tagAcaoId) return NextResponse.json({ error: 'Não consegui criar/achar a tag nativa nesta conta para montar a META COMPRA.' }, { status: 400 });
        modelo.metaPersonalizada = { nome: NOME_META_COMPRA };
      } else if (metaEscolhida === 'acao') {
        const idAcao = String(b.meta_acao_id || '').replace(/\D/g, '');
        const acao = idAcao ? (await listConversionActions(destino)).find((a: any) => String(a.id) === idAcao && a.status === 'ENABLED') : null;
        if (!acao) return NextResponse.json({ error: 'A ação de conversão escolhida para a meta não existe (ou não está ativa) na conta de destino.' }, { status: 400 });
        modelo.metaPersonalizada = { nome: `Meta - ${String(acao.name)}`.slice(0, 80) };
        acaoDaMeta = idAcao;
      } else if (!validar && !tagAcaoId) modelo.metaPersonalizada = null; // sem escolha: a da original só vai se a conta tiver a tag nativa

      metaAviso = modelo.metaPersonalizada?.nome || null;
      try {
        const lc = locaisDoModelo(modelo);
        const paises = lc.paises.map(nomePais).join(', ') || 'sem país definido';
        const idiomas = lc.idiomas.length ? lc.idiomas.map(nomeIdioma).join(', ') : 'todos os idiomas';
        localAviso = `${paises} · ${idiomas}`;
      } catch { /* sem a linha de local */ }
      esperado = corpoCompleto(modelo);
      orcamento = b.orcamento ? Number(String(b.orcamento).replace(',', '.')) : modelo.orcamentoDia;
      if (!(orcamento > 0)) return NextResponse.json({ error: 'Orçamento por dia inválido.' }, { status: 400 });
      // Logo novo (IA), pedido na tela ou pelo agente — mesmo motivo da variação de texto. Best-effort: falhar aqui não trava a subida.
      let logoOverrideBase64: string | undefined;
      if (b.logo_url && !validar) {
        try { logoOverrideBase64 = await logoDoLink(String(b.logo_url)); }
        catch (e) { return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 400 }); }
      } else if (b.logo_ia === true && !validar) {
        try { logoOverrideBase64 = await gerarLogoIA(produto.label || produto.name); }
        catch (e) { av.push(`Não consegui gerar o logo novo com IA: ${e instanceof Error ? e.message : String(e)} — o logo ficou o original.`); }
      }
      // Lance pedido (Subidor/MCP): MAX = maximizar conversões sem alvo; cpa = alvo de CPA em reais. Sem pedido: igual à original.
      const cpa = Number(String(b.cpa ?? '').replace(',', '.'));
      // Demand Gen com CPA alvo = lance TARGET_CPA (o Google recusa target_cpa dentro de maximize_conversions: testado 11/12/2026).
      if (b.lance === 'MAX') { modelo.bidding = 'MAXIMIZE_CONVERSIONS'; modelo.targetCpaMicros = null; }
      else if (cpa > 0) { modelo.bidding = 'TARGET_CPA'; modelo.targetCpaMicros = String(Math.round(cpa * 1_000_000)); }
      const tipoLance: 'MAX' | 'CPA' = modelo.targetCpaMicros ? 'CPA' : 'MAX';
      lanceAviso = modelo.targetCpaMicros ? `CPA alvo ${(Number(modelo.targetCpaMicros) / 1_000_000).toLocaleString('pt-BR')}` : 'Maximizar conversões';
      // Início (Subidor/MCP): "AAAA-MM-DD HH:MM:SS" no fuso da conta.
      const inicio = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(String(b.inicio || '')) ? String(b.inicio) : undefined;
      const r = await criarCopiaCompleta(destino, modelo, { nome, orcamentoDia: orcamento, ativar, acaoTagId: acaoDaMeta, tipoLance, inicio }, { validateOnly: validar, logoOverrideBase64 });
      campaignIdNova = r.campaignId; avisos = [...av, ...r.avisos]; bidding = modelo.bidding; nomeOrigem = modelo.nome;
      resumo = `${r.grupos} grupo(s), ${r.anuncios} anúncio(s)`;
    }

    if (validar) {
      // Prova de que só validou: pergunta ao Google se existe alguma campanha com esse nome na conta de destino.
      const achou = await gaqlForAccount(destino, `SELECT campaign.id FROM campaign WHERE campaign.name = '${nome.replace(/\\/g, '').replace(/'/g, '')}' AND campaign.status != 'REMOVED'`);
      return NextResponse.json({ ok: true, validado: true, nadaCriado: achou.length === 0, tipo, resumo, avisos, conta: destino.label || destino.customerId });
    }

    avisos.push(...avisos0);

    // Liga a campanha nova ao produto e já deixa na cópia local, pra aparecer no dash sem esperar a sincronização.
    await d1Query(`INSERT INTO upfiy_campaign_settings (customer_id, campaign_id, product_name, product_source, updated_at) VALUES (?, ?, ?, 'manual', CURRENT_TIMESTAMP)
      ON CONFLICT(customer_id, campaign_id) DO UPDATE SET product_name = excluded.product_name, product_source = 'manual', updated_at = CURRENT_TIMESTAMP`, [destino.customerId, campaignIdNova, produto.name]);
    await d1Query(`INSERT OR REPLACE INTO upfiy_campaign_meta (customer_id, campaign_id, account_label, name, status, channel_type, bidding, budget, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)`,
      [destino.customerId, campaignIdNova, destino.label || destino.customerId, nome, ativar ? 'ENABLED' : 'PAUSED', tipo, bidding, orcamento]);

    // CONFERÊNCIA: relê a campanha que acabou de nascer e compara com o que era para ser criado. Se o Google descartou ou mudou algo, aparece aqui.
    let conferencia: { identica: boolean; diferencas: string[] } | null = null;
    try {
      let real: Corpo;
      if (tipo === 'SEARCH') real = corpoPesquisa(await lerModeloPesquisa(destino, campaignIdNova));
      else real = corpoCompleto(await lerModeloCompleto(destino, campaignIdNova));
      const diferencas = esperado ? compararCorpos(esperado, real) : [];
      conferencia = { identica: diferencas.length === 0, diferencas };
    } catch (e) {
      conferencia = { identica: false, diferencas: ['Não consegui reler a campanha nova para conferir: ' + (e instanceof Error ? e.message : String(e))] };
    }

    const quem = user.user_metadata?.name || user.email;
    const quando = new Date().toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
    // Gestor da conta de destino (tela Gestores) para o aviso dizer QUEM cuida dela, além de quem subiu.
    // O gestor escolhido na tela vale para esta campanha; sem escolha, o gestor cadastrado na conta de destino.
    const escolhido = b.gestor_id ? (await d1Query('SELECT id, nome FROM upfiy_gestores WHERE id = ? AND ativo = 1', [Number(b.gestor_id)]).catch(() => [] as any[]))[0] : null;
    const gestorDaContaNome = (await d1Query('SELECT g.nome AS nome FROM google_ads_accounts a JOIN upfiy_gestores g ON g.id = a.gestor_id WHERE a.customer_id = ? LIMIT 1', [destino.customerId]).catch(() => [] as any[]))[0]?.nome as string | undefined;
    // gestor_nome: quem sobe pelo Subidor/MCP diz o gestor (ex.: "Alee") sem precisar estar cadastrado.
    const gestorNome = (typeof b.gestor_nome === 'string' && b.gestor_nome.trim().slice(0, 40)) || (escolhido?.nome as string | undefined) || gestorDaContaNome;
    if (escolhido) {
      await d1Query("INSERT OR REPLACE INTO kv_config (key, value, updated_at) VALUES (?, ?, CURRENT_TIMESTAMP)", [`CAMP_GESTOR_${campaignIdNova}`, String(escolhido.id)]).catch(() => {});
      // Conta sem gestor cadastrado: se pediram, este gestor passa a ser o dela (alertas e avisos passam a citá-lo).
      if (b.gestor_conta === true && !gestorDaContaNome) await d1Query('UPDATE google_ads_accounts SET gestor_id = ? WHERE customer_id = ? AND refresh_token IS NOT NULL', [Number(escolhido.id), destino.customerId]).catch(() => {});
    }
    const ehTeste = b.modo === 'teste';
    // O que realmente nasceu no Google (lance, UTMs, página, anúncios): vai no aviso. Se a leitura falhar, o aviso sai sem esse bloco.
    const conferenciaAviso = await conferirCampanhaNova(destino, campaignIdNova).catch(() => null);
    // Subidor/MCP pede o aviso completo (aviso_completo); o painel segue no formato curto do dono (09/12).
    const montarAviso = b.aviso_completo === true ? textoCampanhaCompleta : textoCampanhaCriada;
    const texto = montarAviso({
      teste: ehTeste, tipo: t.rotulo, produto: produto.label || produto.name, nome, origemNome: nomeOrigem,
      contaDestino: destino.label || destino.customerId, contaOrigem: outraConta ? (origem.label || origem.customerId) : null,
      orcamento, resumo, ativa: ativar, tagCriada: !!tag?.criada, avisos, gestor: gestorNome, quem: String(quem), quando,
      meta: metaAviso, local: localAviso, conferencia: conferenciaAviso,
      lance: lanceAviso, inicio: b.inicio ? String(b.inicio).slice(0, 16) : null,
    });
    // sem_aviso: o Resgate em lote cria dezenas de cópias e manda UM resumo no fim, em vez de um aviso por campanha.
    const avisou = b.sem_aviso === true ? false : await avisarGrupo(texto);
    // Marca que o painel JÁ avisou esta campanha: o monitor da VPS não repete o aviso de "campanha nova" (só segue com o balanço de 3h e 24h).
    await d1Query("INSERT OR REPLACE INTO kv_config (key, value, updated_at) VALUES (?, '1', CURRENT_TIMESTAMP)", [`NEWCAMP_PAINEL_${campaignIdNova}`]).catch(() => {});

    return NextResponse.json({ ok: true, campaignId: campaignIdNova, nome, tipo, resumo, ativar, avisouGrupo: avisou, conta: destino.label || destino.customerId, avisos, tag, conferencia });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 400 });
  }
}
