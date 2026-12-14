import { createHash } from 'crypto';
import { d1Query } from './d1';
import { criarResolvedorDeProduto, gaqlForAccount, mutateGoogleAds, tokenDeAcessoDaConta } from './google-ads-d1';

/**
 * Públicos automáticos no Google Ads: a lista de COMPRADORES de cada produto (Customer Match), para excluir das campanhas
 * quem já comprou (e, depois, buscar parecidos).
 *
 * Como funciona, em três passos, cada um numa função:
 *   1) compradoresDoProduto: lê as compras do produto no banco e devolve e-mail/telefone já normalizados e com hash SHA-256
 *      (o painel nunca manda o dado em claro ao Google; a normalização e o hash são os MESMOS do Worker, que já envia
 *      conversões com e-mail/telefone pela Data Manager API);
 *   2) garantirLista: acha ou cria, na conta, a lista "TrueTrack · Compradores · <produto>" (Google Ads API, userListOperation,
 *      crmBasedUserList com uploadKeyType CONTACT_INFO);
 *   3) enviarMembros: sobe os membros pela Data Manager API (audienceMembers:ingest). Desde 01/04/2026 o caminho antigo da
 *      Google Ads API (OfflineUserDataJobService / UserDataService) devolve CUSTOMER_NOT_ALLOWLISTED_FOR_THIS_FEATURE para
 *      quem não usava Customer Match antes; por isso só a Data Manager API é usada aqui;
 *   4) excluirNasCampanhas: põe a lista como exclusão (critério negativo de user_list) nas campanhas ativas da conta que
 *      são do produto. Em Demand Gen tenta a campanha e, se o Google recusar, cai para os grupos de anúncios.
 *
 * Tudo aceita { validateOnly: true }: o Google confere o pedido e NÃO cria nada. É o modo de todos os testes feitos até aqui.
 * Nenhuma função grava no banco.
 */

const DATA_MANAGER = 'https://datamanager.googleapis.com/v1';
/** Máximo de membros por pedido ao audienceMembers:ingest (limite da Data Manager API). */
export const MEMBROS_POR_PEDIDO = 10_000;
/** Máximo de identificadores (e-mail/telefone) por pessoa (limite da Data Manager API). */
export const IDENTIFICADORES_POR_PESSOA = 10;
/** Prazo (dias) que uma pessoa fica na lista depois do último envio. 540 é o máximo e o padrão do Google. */
export const DIAS_NA_LISTA = 540;
/** Período padrão de compras que entram na lista. */
export const DIAS_PADRAO = 90;

// ---------------------------------------------------------------------------------------------------------------------
// Partes puras (sem rede): normalização, hash, dedupe, nome da lista. Testadas em scripts/teste-publicos.ts.
// ---------------------------------------------------------------------------------------------------------------------

/** Texto limpo ou null (igual ao clean() do Worker). */
function limpar(v: unknown): string | null {
  if (v == null) return null;
  const s = String(v).trim();
  return s === '' || s === 'undefined' || s === 'null' ? null : s;
}

/**
 * E-mail como o Worker normaliza antes do hash: sem espaços nas pontas e em minúsculas.
 * (O guia de formatação do Google também tira os pontos e o "+sufixo" de endereços @gmail.com; o Worker NÃO faz isso, e aqui
 * segue o Worker para os dois gerarem o mesmo hash. Se um dia mudar, mudar nos dois.)
 */
export function normalizarEmail(v: unknown): string | null {
  const s = limpar(v);
  if (!s) return null;
  const e = s.toLowerCase();
  return e.includes('@') ? e : null;
}

/**
 * Telefone em E.164 ("+" e só dígitos), como o Worker exige para enviar: entre 12 e 15 dígitos (com o código do país).
 * Número sem DDI e com até 11 dígitos ganha o 55 do Brasil, igual ao normalizePhone do Worker. Fora disso devolve null:
 * formato errado atrapalha o casamento e o Google recusa.
 */
export function normalizarTelefone(v: unknown): string | null {
  const s = limpar(v);
  if (!s) return null;
  const temDdi = s.charAt(0) === '+';
  let digitos = s.replace(/\D/g, '');
  if (!digitos) return null;
  if (!temDdi && digitos.length <= 11) digitos = '55' + digitos;
  if (digitos.length < 12 || digitos.length > 15) return null;
  return '+' + digitos;
}

/** SHA-256 em hexadecimal minúsculo (o Worker usa crypto.subtle; aqui é o crypto do Node, mesmo resultado). */
export function sha256Hex(valor: string): string {
  return createHash('sha256').update(valor, 'utf8').digest('hex');
}

/** Nome da lista no Google Ads. Um nome só por produto: é por ele que garantirLista acha a lista que já existe. */
export const PREFIXO_LISTA = 'TrueTrack · Compradores · ';
export function nomeDaLista(produto: string): string {
  const p = String(produto || '').trim();
  if (!p) throw new Error('Produto vazio: não dá para nomear a lista.');
  return PREFIXO_LISTA + p;
}

/** Um identificador com hash, no formato da Data Manager API (UserIdentifier). */
export type Identificador = { emailAddress: string } | { phoneNumber: string };
/** Uma pessoa da lista (AudienceMember.userData). */
export type Membro = { userData: { userIdentifiers: Identificador[] } };

export type LinhaDeCompra = { email?: unknown; telefone?: unknown };
export type EstatisticasMembros = {
  /** compras lidas */ linhas: number;
  /** compras com e-mail válido */ comEmail: number;
  /** compras com telefone válido */ comTelefone: number;
  /** compras sem e-mail nem telefone utilizável */ semDado: number;
  /** compras repetidas da mesma pessoa (não viram membro novo) */ repetidas: number;
  /** pessoas distintas */ pessoas: number;
};

/**
 * Transforma compras em membros: normaliza, faz o hash e junta por pessoa (a mesma pessoa com várias compras vira UM membro;
 * se numa compra ela deu o telefone e noutra não, o telefone entra no mesmo membro). A chave da pessoa é o e-mail; sem e-mail,
 * o telefone. Devolve só hashes: nada em claro sai desta função.
 */
export function montarMembros(linhas: LinhaDeCompra[]): { membros: Membro[]; estatisticas: EstatisticasMembros } {
  const porPessoa = new Map<string, Set<string>>(); // chave -> identificadores em JSON (para não repetir)
  const est: EstatisticasMembros = { linhas: linhas.length, comEmail: 0, comTelefone: 0, semDado: 0, repetidas: 0, pessoas: 0 };
  for (const l of linhas) {
    const email = normalizarEmail(l.email);
    const tel = normalizarTelefone(l.telefone);
    if (email) est.comEmail++;
    if (tel) est.comTelefone++;
    if (!email && !tel) { est.semDado++; continue; }
    const ids: string[] = [];
    if (email) ids.push(JSON.stringify({ emailAddress: sha256Hex(email) }));
    if (tel) ids.push(JSON.stringify({ phoneNumber: sha256Hex(tel) }));
    const chave = email ? 'e:' + sha256Hex(email) : 't:' + sha256Hex(tel!);
    const atual = porPessoa.get(chave);
    if (atual) { est.repetidas++; for (const id of ids) atual.add(id); }
    else porPessoa.set(chave, new Set(ids));
  }
  const membros: Membro[] = [];
  for (const ids of porPessoa.values()) {
    membros.push({ userData: { userIdentifiers: [...ids].slice(0, IDENTIFICADORES_POR_PESSOA).map((j) => JSON.parse(j) as Identificador) } });
  }
  est.pessoas = membros.length;
  return { membros, estatisticas: est };
}

/** Divide os membros em lotes do tamanho que a API aceita. */
export function dividirEmLotes<T>(itens: T[], tamanho = MEMBROS_POR_PEDIDO): T[][] {
  const lotes: T[][] = [];
  for (let i = 0; i < itens.length; i += tamanho) lotes.push(itens.slice(i, i + tamanho));
  return lotes;
}

/** Texto seguro dentro de aspas simples numa consulta GAQL. */
function gaqlTexto(s: string): string {
  return "'" + String(s).replace(/\\/g, '\\\\').replace(/'/g, "\\'") + "'";
}

// ---------------------------------------------------------------------------------------------------------------------
// (a) Compradores do produto: lê o banco (só SELECT, filtrado por produto e período).
// ---------------------------------------------------------------------------------------------------------------------

export async function compradoresDoProduto(produto: string, dias = DIAS_PADRAO): Promise<{ membros: Membro[]; estatisticas: EstatisticasMembros }> {
  const n = Math.max(1, Math.min(540, Math.floor(Number(dias) || DIAS_PADRAO)));
  // Só as colunas da pessoa, só compras aprovadas do produto, só o período: nada de JOIN nem de varrer a tabela inteira.
  const linhas = await d1Query(
    `SELECT customer_email AS email, customer_phone AS telefone FROM purchases
     WHERE event_name = 'purchase' AND product_name = ? AND created_at >= datetime('now', ?)
       AND (customer_email IS NOT NULL OR customer_phone IS NOT NULL)`,
    [produto, `-${n} days`]
  );
  return montarMembros(linhas as LinhaDeCompra[]);
}

// ---------------------------------------------------------------------------------------------------------------------
// (b) Garantir a lista na conta.
// ---------------------------------------------------------------------------------------------------------------------

export type ListaDeCompradores = {
  nome: string;
  /** customers/<conta>/userLists/<id>; em validateOnly, quando a lista ainda não existe, é um id temporário (-1). */
  resourceName: string;
  /** id da lista (é o productDestinationId da Data Manager API); null enquanto a lista não existe de verdade. */
  id: string | null;
  /** true = já existia; false = criada agora (ou só validada, em validateOnly). */
  existia: boolean;
  /** tamanho que o Google mostra (0 até a lista ter 100 pessoas). */
  tamanho: number | null;
  /** OPEN aceita gente nova; CLOSED não. */
  membershipStatus: string | null;
  /** Em validateOnly com lista nova: a operação de criar, para quem quiser validar junto com a exclusão (id temporário). */
  operacaoCriar?: Record<string, any>;
};

/** Lê as listas de clientes (Customer Match) da conta; com apenasCrm=false, todas as listas de usuários. 1 operação da cota. */
export async function listarListasDaConta(acc: any, apenasCrm = true): Promise<{ id: string; nome: string; resourceName: string; tamanho: number | null; membershipStatus: string | null; tipo: string }[]> {
  const rows: any[] = await gaqlForAccount(acc,
    `SELECT user_list.id, user_list.name, user_list.resource_name, user_list.size_for_display, user_list.membership_status, user_list.type
     FROM user_list${apenasCrm ? " WHERE user_list.type = 'CRM_BASED'" : ''}`);
  return rows.map((r) => ({
    id: String(r.userList.id), nome: String(r.userList.name || ''), resourceName: String(r.userList.resourceName),
    tamanho: r.userList.sizeForDisplay != null ? Number(r.userList.sizeForDisplay) : null,
    membershipStatus: r.userList.membershipStatus ? String(r.userList.membershipStatus) : null, tipo: String(r.userList.type || ''),
  }));
}

/** Acha a lista do produto na conta (pelo nome). null se não existe. */
export async function acharLista(acc: any, produto: string): Promise<ListaDeCompradores | null> {
  const nome = nomeDaLista(produto);
  const rows: any[] = await gaqlForAccount(acc,
    `SELECT user_list.id, user_list.resource_name, user_list.size_for_display, user_list.membership_status
     FROM user_list WHERE user_list.name = ${gaqlTexto(nome)} AND user_list.type = 'CRM_BASED'`);
  const u = rows[0]?.userList;
  if (!u) return null;
  return {
    nome, resourceName: String(u.resourceName), id: String(u.id), existia: true,
    tamanho: u.sizeForDisplay != null ? Number(u.sizeForDisplay) : null, membershipStatus: u.membershipStatus ? String(u.membershipStatus) : null,
  };
}

/** A operação de criar a lista, do jeito que o googleAds:mutate aceita. */
export function operacaoCriarLista(customerId: string, produto: string, resourceName?: string): Record<string, any> {
  return {
    userListOperation: {
      create: {
        ...(resourceName ? { resourceName } : {}),
        name: nomeDaLista(produto),
        description: `Compradores de "${produto}" enviados pelo TrueTrack (e-mail/telefone com hash). Use como exclusão nas campanhas do produto.`,
        membershipStatus: 'OPEN',
        membershipLifeSpan: String(DIAS_NA_LISTA),
        crmBasedUserList: { uploadKeyType: 'CONTACT_INFO', dataSourceType: 'FIRST_PARTY' },
      },
    },
  };
}

/**
 * Acha ou cria a lista "TrueTrack · Compradores · <produto>" na conta.
 * Em validateOnly a criação só é conferida pelo Google: a lista NÃO nasce e volta com id temporário.
 */
export async function garantirLista(acc: any, produto: string, opts: { validateOnly?: boolean } = {}): Promise<ListaDeCompradores> {
  const existente = await acharLista(acc, produto);
  if (existente) return existente;
  const cid = String(acc.customerId).replace(/\D/g, '');
  const nome = nomeDaLista(produto);
  if (opts.validateOnly) {
    const temp = `customers/${cid}/userLists/-1`;
    const op = operacaoCriarLista(cid, produto, temp);
    await mutateGoogleAds(acc, [op], { validateOnly: true });
    return { nome, resourceName: temp, id: null, existia: false, tamanho: null, membershipStatus: 'OPEN', operacaoCriar: op };
  }
  const data = await mutateGoogleAds(acc, [operacaoCriarLista(cid, produto)]);
  const rn: string = data?.mutateOperationResponses?.[0]?.userListResult?.resourceName || '';
  const id = rn.split('/').pop();
  if (!id) throw new Error('O Google não devolveu o ID da lista nova.');
  return { nome, resourceName: rn, id, existia: false, tamanho: 0, membershipStatus: 'OPEN' };
}

// ---------------------------------------------------------------------------------------------------------------------
// (c) Enviar membros pela Data Manager API.
// ---------------------------------------------------------------------------------------------------------------------

export type ResultadoEnvio = {
  lotes: number;
  membros: number;
  /** requestId de cada lote que o Google aceitou. */
  requestIds: string[];
  /** avisos por campo que o Google devolveu (fieldWarnings), resumidos. */
  avisos: string[];
  validateOnly: boolean;
};

/** Monta o corpo do audienceMembers:ingest de UM lote (função pura, testável). */
export function corpoDoEnvio(p: { customerId: string; loginCustomerId?: string | null; listaId: string; membros: Membro[]; validateOnly?: boolean }): Record<string, any> {
  const operatingAccount = { accountType: 'GOOGLE_ADS', accountId: String(p.customerId).replace(/\D/g, '') };
  const destino: Record<string, any> = { reference: 'lista', operatingAccount, productDestinationId: String(p.listaId) };
  // Conta acessada por uma administradora: o login é a administradora. Hoje nenhuma conta do painel tem (login_customer_id vazio).
  if (p.loginCustomerId) destino.loginAccount = { accountType: 'GOOGLE_ADS', accountId: String(p.loginCustomerId).replace(/\D/g, '') };
  return {
    destinations: [destino],
    audienceMembers: p.membros.map((m) => ({ destinationReferences: ['lista'], userData: m.userData })),
    // Compradores do próprio produto: dado de primeira mão, consentido na compra. O Google recusa membro com consentimento negado.
    consent: { adUserData: 'CONSENT_GRANTED', adPersonalization: 'CONSENT_GRANTED' },
    encoding: 'HEX',
    // Obrigatório para userData: declara que a conta aceitou os termos de Customer Match (o aceite em si é no Google Ads, não aqui).
    termsOfService: { customerMatchTermsOfServiceStatus: 'ACCEPTED' },
    ...(p.validateOnly ? { validateOnly: true } : {}),
  };
}

/** Mensagem clara de erro da Data Manager API (o "There was a problem with the request" esconde o motivo em details[].fieldViolations). */
function erroDataManager(body: any, status: number): string {
  const violacoes = ((body?.error?.details || []) as any[]).flatMap((d) => d.fieldViolations || []);
  const v = violacoes[0];
  if (v?.reason === 'DESTINATION_ACCOUNT_ENHANCED_CONVERSIONS_TERMS_NOT_SIGNED' || v?.reason === 'CUSTOMER_MATCH_TERMS_NOT_SIGNED' || /terms/i.test(String(v?.description || ''))) {
    return `a conta não aceitou os termos de Customer Match no Google Ads (Ferramentas > Gerenciador de públicos-alvo) · ${v?.reason || ''} ${v?.description || ''}`.trim();
  }
  const base = v ? `${v.reason || ''}${v.field ? ` (${v.field})` : ''}: ${v.description || ''}` : (body?.error?.message || `HTTP ${status}`);
  const codigo = body?.error?.status ? ` [${body.error.status}]` : '';
  return `${base}${codigo}`.trim();
}

/**
 * Sobe os membros para a lista pela Data Manager API, em lotes de até 10.000.
 * Precisa do escopo "datamanager" no login da conta (contas conectadas antes de 15/06/2026 podem não ter: dá 401/403; reconectar).
 * Em validateOnly o Google confere o pedido e não grava nada; os erros voltam iguais aos de um envio real.
 */
export async function enviarMembros(acc: any, lista: Pick<ListaDeCompradores, 'id'>, membros: Membro[], opts: { validateOnly?: boolean } = {}): Promise<ResultadoEnvio> {
  if (!lista.id) throw new Error('A lista ainda não existe no Google (sem id): crie a lista antes de enviar os membros.');
  const token = await tokenDeAcessoDaConta(acc);
  const r: ResultadoEnvio = { lotes: 0, membros: 0, requestIds: [], avisos: [], validateOnly: !!opts.validateOnly };
  for (const lote of dividirEmLotes(membros)) {
    const corpo = corpoDoEnvio({ customerId: acc.customerId, loginCustomerId: acc.loginCustomerId, listaId: lista.id, membros: lote, validateOnly: opts.validateOnly });
    const res = await fetch(`${DATA_MANAGER}/audienceMembers:ingest`, {
      method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(corpo),
    });
    const body: any = await res.json().catch(() => ({}));
    if (!res.ok) {
      if (res.status === 401 || res.status === 403) {
        throw new Error(`Data Manager API recusou o login (HTTP ${res.status}): a conta precisa ser reconectada com o escopo "datamanager". ${erroDataManager(body, res.status)}`);
      }
      throw new Error(`Data Manager API: ${erroDataManager(body, res.status)}`);
    }
    r.lotes++; r.membros += lote.length;
    if (body?.requestId) r.requestIds.push(String(body.requestId));
    for (const w of (body?.fieldWarnings || []) as any[]) {
      const t = `${w.reason || ''}${w.field ? ` (${w.field})` : ''}: ${w.description || ''}`.trim();
      if (t && !r.avisos.includes(t)) r.avisos.push(t);
    }
  }
  return r;
}

// ---------------------------------------------------------------------------------------------------------------------
// (d) Excluir a lista nas campanhas ativas do produto.
// ---------------------------------------------------------------------------------------------------------------------

export type CampanhaDoProduto = { campaignId: string; nome: string; canal: string; status: string };

/** Campanhas ATIVAS da conta que são do produto, pela regra única de produto (cópia local: não gasta cota do Google). */
export async function campanhasAtivasDoProduto(acc: any, produto: string, resolvedor?: Awaited<ReturnType<typeof criarResolvedorDeProduto>>): Promise<CampanhaDoProduto[]> {
  const cid = String(acc.customerId);
  const [rows, res] = await Promise.all([
    d1Query("SELECT campaign_id, name, channel_type, status FROM upfiy_campaign_meta WHERE customer_id = ? AND status = 'ENABLED'", [cid]),
    resolvedor ?? criarResolvedorDeProduto(),
  ]);
  return rows
    .filter((r) => res.produtoDe(cid, String(r.campaign_id)) === produto)
    .map((r) => ({ campaignId: String(r.campaign_id), nome: String(r.name || ''), canal: String(r.channel_type || ''), status: String(r.status || '') }));
}

/** Campanhas da conta que JÁ têm esta lista como exclusão (na campanha). 1 operação da cota. */
export async function campanhasQueJaExcluem(acc: any, listaResourceName: string): Promise<Set<string>> {
  const rows: any[] = await gaqlForAccount(acc,
    `SELECT campaign.id FROM campaign_criterion
     WHERE campaign_criterion.type = 'USER_LIST' AND campaign_criterion.negative = TRUE AND campaign_criterion.status != 'REMOVED'
       AND campaign_criterion.user_list.user_list = ${gaqlTexto(listaResourceName)}`);
  return new Set(rows.map((r) => String(r.campaign.id)));
}

export type ResultadoExclusao = {
  validateOnly: boolean;
  /** campanhas em que a exclusão entrou (ou foi validada) direto na campanha */
  naCampanha: CampanhaDoProduto[];
  /** campanhas em que a exclusão entrou (ou foi validada) como critério negativo nos grupos de anúncios, com quantos grupos */
  nosGrupos: (CampanhaDoProduto & { grupos: number })[];
  /** campanhas Demand Gen com "público agrupado": a exclusão entrou DENTRO dos objetos Público (audience.exclusion_dimension) */
  nosPublicos: (CampanhaDoProduto & { publicosAtualizados: number; publicosCriados: number; grupos: number })[];
  /** campanhas que já tinham a exclusão */
  jaTinham: CampanhaDoProduto[];
  /** campanhas em que não deu, com o erro do Google copiado */
  erros: (CampanhaDoProduto & { erro: string })[];
};

/** Nome do Público (objeto Audience) que o painel cria num grupo Demand Gen que não tem nenhum, só para carregar a exclusão. */
export const PREFIXO_PUBLICO_EXCLUSAO = 'TrueTrack · Exclusão · ';

/**
 * Operações para excluir a lista numa campanha Demand Gen com "público agrupado" (use_audience_grouped = true). Nesse modo o
 * Google recusa o critério negativo de user_list na campanha ("The Criterion is not allowed to be excluded") e no grupo
 * ("Audience segment attachment is not allowed when use audience grouped bit is set to true"): a exclusão mora DENTRO do objeto
 * Público, em audience.exclusion_dimension.exclusions (confirmado com validateOnly em 10/10/2026, conta C4-PF11).
 *  - grupo com Público: atualiza o Público (máscara exclusion_dimension.exclusions), mantendo as exclusões que ele já tem;
 *  - grupo sem Público: cria um Público só com a exclusão ("TrueTrack · Exclusão · <produto>") e liga no grupo.
 * Atenção: o Público tem escopo da CONTA; se ele estiver em outra campanha, a exclusão vale lá também (é o mesmo produto, em geral).
 */
async function operacoesExclusaoPublicoAgrupado(acc: any, campanhaId: string, lista: ListaDeCompradores): Promise<{ ops: Record<string, any>[]; atualizados: number; criados: number; grupos: number; jaTinham: number }> {
  const cid = String(acc.customerId).replace(/\D/g, '');
  const [grupos, criterios]: [any[], any[]] = await Promise.all([
    gaqlForAccount(acc, `SELECT ad_group.id, ad_group.audience_setting.use_audience_grouped FROM ad_group WHERE campaign.id = ${campanhaId} AND ad_group.status = 'ENABLED'`),
    gaqlForAccount(acc, `SELECT ad_group.id, ad_group_criterion.audience.audience FROM ad_group_criterion WHERE campaign.id = ${campanhaId} AND ad_group_criterion.status != 'REMOVED' AND ad_group_criterion.type = 'AUDIENCE' AND ad_group.status = 'ENABLED'`),
  ]);
  const publicoDoGrupo = new Map<string, string>(criterios.map((r) => [String(r.adGroup.id), String(r.adGroupCriterion.audience.audience)]));
  const refs = [...new Set(publicoDoGrupo.values())];
  const publicos: any[] = refs.length
    ? await gaqlForAccount(acc, `SELECT audience.resource_name, audience.exclusion_dimension FROM audience WHERE audience.resource_name IN (${refs.map(gaqlTexto).join(',')})`)
    : [];
  const ops: Record<string, any>[] = [];
  let atualizados = 0, criados = 0, jaTinham = 0;
  const feitos = new Set<string>();
  for (const ref of refs) {
    if (feitos.has(ref)) continue;
    feitos.add(ref);
    const aud = publicos.find((p) => p.audience?.resourceName === ref)?.audience;
    const atuais: any[] = aud?.exclusionDimension?.exclusions || [];
    if (atuais.some((x) => x?.userList?.userList === lista.resourceName)) { jaTinham++; continue; }
    ops.push({ audienceOperation: { update: { resourceName: ref, exclusionDimension: { exclusions: [...atuais, { userList: { userList: lista.resourceName } }] } }, updateMask: 'exclusion_dimension.exclusions' } });
    atualizados++;
  }
  // Grupos sem Público: um Público novo (por campanha) só com a exclusão, ligado em cada um deles.
  const semPublico = grupos.map((g) => String(g.adGroup.id)).filter((gid) => !publicoDoGrupo.has(gid));
  if (semPublico.length) {
    const nomeBase = PREFIXO_PUBLICO_EXCLUSAO + lista.nome.slice(PREFIXO_LISTA.length);
    const temp = `customers/${cid}/audiences/-2`;
    ops.push({ audienceOperation: { create: { resourceName: temp, name: `${nomeBase} (${campanhaId})`, scope: 'CUSTOMER', exclusionDimension: { exclusions: [{ userList: { userList: lista.resourceName } }] } } } });
    for (const gid of semPublico) ops.push({ adGroupCriterionOperation: { create: { adGroup: `customers/${cid}/adGroups/${gid}`, audience: { audience: temp } } } });
    criados++;
  }
  return { ops, atualizados, criados, grupos: grupos.length, jaTinham };
}

/**
 * Adiciona a lista como EXCLUSÃO nas campanhas ativas da conta ligadas ao produto.
 * Primeiro tenta na campanha (critério negativo de user_list). Se o Google recusar numa campanha Demand Gen:
 *   - grupos com "público agrupado": a exclusão vai dentro dos objetos Público (ver operacoesExclusaoPublicoAgrupado);
 *   - grupos sem isso: critério negativo de user_list em cada grupo ativo.
 * Com { validateOnly: true } nada é criado: a lista com id temporário (-1) é criada junto na mesma validação, para o Google
 * conferir o pedido inteiro. Cada campanha é uma chamada atômica: ou entra tudo nela, ou nada.
 */
export async function excluirNasCampanhas(acc: any, lista: ListaDeCompradores, opts: { validateOnly?: boolean; campanhas?: CampanhaDoProduto[]; produto?: string } = {}): Promise<ResultadoExclusao> {
  const cid = String(acc.customerId).replace(/\D/g, '');
  const campanhas = opts.campanhas ?? (opts.produto ? await campanhasAtivasDoProduto(acc, opts.produto) : []);
  const r: ResultadoExclusao = { validateOnly: !!opts.validateOnly, naCampanha: [], nosGrupos: [], nosPublicos: [], jaTinham: [], erros: [] };
  if (!campanhas.length) return r;

  // Lista temporária (validateOnly, lista ainda não criada): o critério só vale junto com a operação de criar, na mesma chamada.
  const prefixo = lista.operacaoCriar && opts.validateOnly ? [lista.operacaoCriar] : [];
  const jaTem = lista.id ? await campanhasQueJaExcluem(acc, lista.resourceName).catch(() => new Set<string>()) : new Set<string>();

  for (const c of campanhas) {
    if (jaTem.has(c.campaignId)) { r.jaTinham.push(c); continue; }
    const opCampanha = { campaignCriterionOperation: { create: { campaign: `customers/${cid}/campaigns/${c.campaignId}`, negative: true, userList: { userList: lista.resourceName } } } };
    try {
      await mutateGoogleAds(acc, [...prefixo, opCampanha], { validateOnly: opts.validateOnly });
      r.naCampanha.push(c);
      continue;
    } catch (e) {
      const erro = e instanceof Error ? e.message : String(e);
      if (c.canal !== 'DEMAND_GEN') { r.erros.push({ ...c, erro }); continue; }
      try {
        const grupos: any[] = await gaqlForAccount(acc, `SELECT ad_group.id, ad_group.audience_setting.use_audience_grouped FROM ad_group WHERE campaign.id = ${c.campaignId} AND ad_group.status = 'ENABLED'`);
        if (!grupos.length) { r.erros.push({ ...c, erro: `na campanha: ${erro} · e a campanha não tem grupo ativo` }); continue; }
        const agrupados = grupos.filter((g) => g.adGroup.audienceSetting?.useAudienceGrouped);
        if (agrupados.length) {
          // Demand Gen com público agrupado: dentro dos objetos Público.
          const p = await operacoesExclusaoPublicoAgrupado(acc, c.campaignId, lista);
          if (!p.ops.length) { r.jaTinham.push(c); continue; }
          await mutateGoogleAds(acc, [...prefixo, ...p.ops], { validateOnly: opts.validateOnly });
          r.nosPublicos.push({ ...c, publicosAtualizados: p.atualizados, publicosCriados: p.criados, grupos: p.grupos });
        } else {
          const ops = grupos.map((g) => ({ adGroupCriterionOperation: { create: { adGroup: `customers/${cid}/adGroups/${g.adGroup.id}`, negative: true, userList: { userList: lista.resourceName } } } }));
          await mutateGoogleAds(acc, [...prefixo, ...ops], { validateOnly: opts.validateOnly });
          r.nosGrupos.push({ ...c, grupos: ops.length });
        }
      } catch (e2) {
        r.erros.push({ ...c, erro: `na campanha: ${erro} · nos grupos/públicos: ${e2 instanceof Error ? e2.message : String(e2)}` });
      }
    }
  }
  return r;
}
