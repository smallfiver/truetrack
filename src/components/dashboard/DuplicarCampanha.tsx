'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Copy, Rocket, X, AlertTriangle } from 'lucide-react';
import { fetchAuthJson } from '@/lib/auth';
import { post } from '@/lib/ui';
import { MERCADOS } from '@/lib/mercados';
import { CaixaFiltro, caixaInput } from './BarraFiltros';
import { CampoDestino, EditorLocais, EditorCriativos, EditorGrupos, gruposDaOriginal, problemasDaEstrutura, estruturaParaPedido, resumoLocais, urlValida, type Criativo, type GrupoEd, type EstruturaOrig, type LocaisEd } from './EstruturaCampanha';

// "Duplicar campanha" — clona uma campanha que já performa com 1 clique: mesmo
// lance, orçamento, segmentação e o MESMO anúncio/vídeo (diferente do "Novo
// teste", que pede vídeo novo). Nasce PAUSADA por padrão — ninguém duplica e
// sai gastando sem revisar antes. Duplica Demand Gen e Pesquisa; os outros tipos aparecem desativados (em espera).
// Dá pra criar em OUTRA conta conectada (repor campanha vencedora quando a conta
// cai): público/lista de remarketing e logo não vão junto, a tela avisa.
type Campanha = { customerId: string; campaignId: string; nome: string; status: string; orcamento: number; conta: string; tipo: string; tipoRotulo: string; suportada: boolean; motivo: string | null; contaSuspensa?: boolean; semProduto?: boolean };
type Conta = { customerId: string; label: string; doProduto: boolean; temTag: boolean; gestorId?: string };
type Gestor = { id: string; nome: string };
type Tag = { criada: boolean; primaria: boolean; motivo: string } | null;
type TagInfo = { conta: string; acoes: { id: string; nome: string; categoria: string; tipo: string; principal: boolean; nossa: boolean; foraDoPadrao?: boolean }[]; nossa: boolean; foraDoPadrao?: boolean; regra: 'existente' | 'principal' | 'secundaria'; motivo: string };
const CATEGORIA: Record<string, string> = { PURCHASE: 'Compra', LEAD: 'Lead', SIGNUP: 'Cadastro', ADD_TO_CART: 'Carrinho', BEGIN_CHECKOUT: 'Início de checkout', PAGE_VIEW: 'Visita', DEFAULT: 'Outra' };
const TIPO_ACAO: Record<string, string> = { WEBPAGE: 'tag do site', UPLOAD_CLICKS: 'envio por sistema', UPLOAD_CALLS: 'ligações', GOOGLE_ANALYTICS_4_PURCHASE: 'GA4', CLICK_TO_CALL: 'ligação' };
type CorpoCampanha = { secoes: { titulo: string; linhas: string[] }[] };
type Conferencia = { identica: boolean; diferencas: string[] } | null;

// A tela é em passos numerados (campanha → conta → TAG → ajustes): cada bloco tem um selo com o estado, pra bater o olho.
function Passo({ n, titulo, selo, children }: { n: number; titulo: string; selo?: { texto: string; tom: 'ok' | 'aviso' | 'erro' | 'neutro' }; children: ReactNode }) {
  const tom = { ok: 'bg-emerald-500/15 text-emerald-300', aviso: 'bg-amber-500/15 text-amber-300', erro: 'bg-red-500/15 text-red-300', neutro: 'bg-white/5 text-zinc-400' };
  return (
    <section className="rounded-xl border border-white/10 bg-[#1E263B]">
      <header className="flex items-center gap-2 px-3.5 py-2.5 border-b border-white/5">
        <span className="w-5 h-5 rounded-full bg-[#E4E6EB]/15 text-[#E4E6EB] text-[11px] font-bold flex items-center justify-center shrink-0">{n}</span>
        <h4 className="text-xs font-semibold text-zinc-100 flex-1 min-w-0 truncate">{titulo}</h4>
        {selo && <span className={`text-[10px] px-2 py-0.5 rounded-full whitespace-nowrap ${tom[selo.tom]}`}>{selo.texto}</span>}
      </header>
      <div className="p-3.5 space-y-3">{children}</div>
    </section>
  );
}

// "Grupo 2 — anúncio 3 (EB08)" vira: Grupo 2 → anúncio 3. Campanha com 20 anúncios deixa de ser uma lista corrida.
const GRUPO = /^(Grupo \d+)\s*[—-]\s*(.*)$/;
function contagemDoCorpo(corpo: { corpo: CorpoCampanha } | null) {
  const secoes = (corpo?.corpo.secoes || []).filter((s) => s.linhas.length > 0);
  const grupos = new Set(secoes.map((s) => s.titulo.match(GRUPO)?.[1]).filter(Boolean));
  return { nGrupos: grupos.size, nAnuncios: secoes.filter((s) => /^Grupo \d+\s*[—-]\s*anúncio/i.test(s.titulo)).length };
}
function CorpoAgrupado({ corpo }: { corpo: { corpo: CorpoCampanha; avisos: string[] } }) {
  const secoes = corpo.corpo.secoes.filter((s) => s.linhas.length > 0);
  const grupos = new Map<string, { titulo: string; linhas: string[] }[]>();
  const gerais: { titulo: string; linhas: string[] }[] = [];
  for (const s of secoes) {
    const m = s.titulo.match(GRUPO);
    if (m) { grupos.set(m[1], [...(grupos.get(m[1]) || []), { titulo: m[2] || m[1], linhas: s.linhas }]); } else gerais.push(s);
  }
  const caixa = (sec: { titulo: string; linhas: string[] }, aberto: boolean) => (
    <details key={sec.titulo} className="group" open={aberto}>
      <summary className="px-3 py-1.5 text-xs font-medium text-zinc-200 cursor-pointer select-none hover:bg-white/[0.03]">{sec.titulo} <span className="text-zinc-500">({sec.linhas.length})</span></summary>
      <ul className="px-3 pb-2.5 space-y-0.5">{sec.linhas.map((l, i) => <li key={i} className="text-[11px] text-zinc-400 break-words">{l}</li>)}</ul>
    </details>
  );
  return (
    <div className="rounded-lg border border-white/10 bg-[#161D31] max-h-96 overflow-y-auto divide-y divide-white/5">
      {corpo.avisos.length > 0 && (
        <div className="p-3 text-[11px] text-amber-300 space-y-0.5"><p className="font-semibold">O que NÃO vai junto:</p>{corpo.avisos.map((a) => <p key={a}>• {a}</p>)}</div>
      )}
      {gerais.map((sec) => caixa(sec, /^(Campanha|Local)/.test(sec.titulo)))}
      {[...grupos.entries()].map(([g, subs]) => (
        <details key={g} className="group">
          <summary className="px-3 py-2 text-xs font-semibold text-zinc-100 cursor-pointer select-none hover:bg-white/[0.03]">{g} <span className="font-normal text-zinc-500">· {subs.filter((x) => /^anúncio/i.test(x.titulo)).length} anúncio(s)</span></summary>
          <div className="pl-3 border-l border-white/10 ml-3 mb-1.5 divide-y divide-white/5">{subs.map((sub) => caixa(sub, false))}</div>
        </details>
      ))}
    </div>
  );
}

const hoje = () => { const d = new Date(); return `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}.${String(d.getFullYear()).slice(2)}`; };

export function DuplicarCampanha({ produto, rotulo, onCriado }: { produto: string; rotulo: string; onCriado?: () => void }) {
  const [aberto, setAberto] = useState(false);
  const [campanhas, setCampanhas] = useState<Campanha[] | null>(null);
  const [contas, setContas] = useState<Conta[]>([]);
  const [gestores, setGestores] = useState<Gestor[]>([]);
  const [buscando, setBuscando] = useState(false); // lendo as campanhas direto no Google (botão "Buscar campanhas novas")
  const [avisoBusca, setAvisoBusca] = useState<string | null>(null);
  const [suspensasFora, setSuspensasFora] = useState<{ campanhas: number; contas: number } | null>(null); // campanhas de contas suspensas não entram na lista
  const [gestorId, setGestorId] = useState(''); // gestor cadastrado responsável por esta campanha ('' = o da conta, se houver)
  const [gestorNaConta, setGestorNaConta] = useState(false); // conta sem gestor: passa a ser este
  const [escolhida, setEscolhida] = useState('');
  const [paraConta, setParaConta] = useState('');
  const [multi, setMulti] = useState(false);                       // duplicar em várias contas de uma vez (só "Duplicar igual")
  const [destSel, setDestSel] = useState<Set<string>>(new Set());  // contas escolhidas quando multi
  const [qtdContas, setQtdContas] = useState('3');
  const [nome, setNome] = useState('');
  const [orcamento, setOrcamento] = useState('');
  const [ativar, setAtivar] = useState(false);
  // Variação entre contas (pedido do dono, 18/10): logo novo (IA gratuita) e título/nome levemente diferentes,
  // pra não repetir o anúncio 100% igual em outra conta — sem perder a promessa que já vende.
  const [logoIA, setLogoIA] = useState(true);
  const [variarTexto, setVariarTexto] = useState(true);
  const [mercadoEscolhido, setMercadoEscolhido] = useState('');
  const [criarTag, setCriarTag] = useState(true); // conta de destino sem a tag nativa (META COMPRA): criar no mesmo clique (padrão: sim)
  // Meta de conversão da campanha nova: meta personalizada com a tag nativa (META COMPRA) (padrão), com uma ação da própria conta, ou as metas padrão da conta.
  const [meta, setMeta] = useState<'truetrack' | 'acao' | 'padrao'>('truetrack');
  const [metaAcao, setMetaAcao] = useState('');
  // Qual conversão fica PRINCIPAL na conta (guia o lance): a tag nativa (META COMPRA) (padrão), outra ação de compra da conta, ou não mexer.
  const [principal, setPrincipal] = useState<'truetrack' | 'acao' | 'manter'>('truetrack');
  const [principalAcao, setPrincipalAcao] = useState('');
  const [corpo, setCorpo] = useState<{ corpo: CorpoCampanha; avisos: string[] } | null>(null); // a campanha por dentro, antes de criar
  const [lendoCorpo, setLendoCorpo] = useState(false);
  const [tagInfo, setTagInfo] = useState<TagInfo | null>(null); // as conversões da conta de destino (lidas do Google ao escolher a conta)
  const [lendoTag, setLendoTag] = useState(false);
  const [erroTag, setErroTag] = useState<string | null>(null);
  const [mostrarCorpo, setMostrarCorpo] = useState(false);
  const [tipoCamp, setTipoCamp] = useState('');
  const [urlOrig, setUrlOrig] = useState(''); // página de destino atual da campanha original
  const [urlFinal, setUrlFinal] = useState(''); // vazio = manter a original
  // Demand Gen: a campanha por dentro, editável. Grupos (tirar, duplicar) e, em cada um, os anúncios (tirar, trocar o vídeo, adicionar).
  const [estruturaOrig, setEstruturaOrig] = useState<EstruturaOrig>([]);
  const [grupos, setGrupos] = useState<GrupoEd[]>([]);
  const [criativos, setCriativos] = useState<Criativo[]>([]); // teste de criativos: os vídeos novos (cada grupo recebe todos)
  // Local e idioma: igual à original, ou escolhidos aqui (países, países excluídos e idiomas).
  const [locaisOrig, setLocaisOrig] = useState<LocaisEd | null>(null);
  const [trocarLocal, setTrocarLocal] = useState(false);
  const [locais, setLocais] = useState<LocaisEd>({ paises: [], excluir: [], idiomas: [] });
  const carregouDe = useRef('');
  const [modo, setModo] = useState<'igual' | 'teste'>('igual'); // duplicar igual, ou "teste de criativos" (o molde com vídeos novos)
  const [estrategia, setEstrategia] = useState<'uma' | 'varias'>('uma'); // teste: 1 campanha com N anúncios, ou 1 campanha por criativo
  const [validacao, setValidacao] = useState<string | null>(null);
  const [validando, setValidando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [criando, setCriando] = useState(false);
  const [confirmando, setConfirmando] = useState(false);
  const [feito, setFeito] = useState<{ nome: string; ativar: boolean; avisouGrupo: boolean; conta: string; avisos: string[]; tipoRotulo: string; resumo: string; tag: Tag; conferencia: Conferencia } | null>(null);

  // Lista de campanhas. `buscar`: lê antes, direto no Google, as contas deste produto e as sem produto (campanha criada no Google
  // há pouco, ou conta recém-conectada). Sem `buscar`, o servidor só lê no Google as contas que o painel nunca leu.
  const carregar = (buscar = false) => {
    if (buscar) { setBuscando(true); setAvisoBusca(null); }
    return fetchAuthJson<{ campanhas: Campanha[]; contas: Conta[]; gestores?: Gestor[]; suspensas?: { campanhas: number; contas: number }; busca?: { contas: number; novas: number; erros: string[] } | null }>(`/api/products/duplicar-campanha?product_id=${encodeURIComponent(produto)}${buscar ? '&buscar=1' : ''}`)
      .then((d) => {
        setCampanhas(d.campanhas); setContas(d.contas || []); setGestores(d.gestores || []); setSuspensasFora(d.suspensas?.campanhas ? d.suspensas : null);
        if (d.busca && (buscar || d.busca.novas > 0 || d.busca.erros.length > 0)) {
          setAvisoBusca(`${d.busca.novas ? `${d.busca.novas} campanha(s) nova(s) encontrada(s)` : 'Nenhuma campanha nova'} em ${d.busca.contas} conta(s) lida(s) no Google agora.${d.busca.erros.length ? ` Não consegui ler ${d.busca.erros.length}: ${d.busca.erros.slice(0, 2).join(' | ')}` : ''}`);
        }
      })
      .catch((e) => setErro(String(e?.message || e)))
      .finally(() => setBuscando(false));
  };
  useEffect(() => {
    if (!aberto) return;
    void carregar();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [aberto, produto]);

  const c = campanhas?.find((x) => `${x.customerId}:${x.campaignId}` === escolhida);
  useEffect(() => {
    if (c) { setNome(`Cópia de ${c.nome} — ${hoje()}`); setOrcamento(String(c.orcamento)); setParaConta(contas.some((k) => k.customerId === c.customerId) ? c.customerId : (contas[0]?.customerId || '')); setConfirmando(false); setCorpo(null); setMostrarCorpo(false); setModo('igual'); setValidacao(null); }
  }, [c]);
  // Origem suspensa não é destino válido (não está na lista de destinos): o valor escolhido nunca pode apontar para ela,
  // senão a tela mostra uma conta e o pedido vai para outra (foi o que gerou "a conta está suspensa").
  useEffect(() => {
    if (contas.length && paraConta && !contas.some((k) => k.customerId === paraConta)) setParaConta(contas[0].customerId);
  }, [contas, paraConta]);
  const destino = contas.find((k) => k.customerId === paraConta);
  // Ao trocar a conta de destino, o gestor volta a ser o cadastrado nela (se houver).
  useEffect(() => { setGestorId(destino?.gestorId || ''); setGestorNaConta(false); }, [paraConta, destino?.gestorId]);
  const outraConta = !!c && !!paraConta && paraConta !== c.customerId;
  // A campanha nova não otimiza sem a nossa TAG na conta de destino. Vale o que o Google diz (tagInfo); enquanto lê, o que o painel sabia.
  const semTag = tagInfo ? !tagInfo.nossa : !!destino && !destino.temTag;
  useEffect(() => {
    if (!aberto || !c || !paraConta) { setTagInfo(null); return; }
    let vivo = true;
    setLendoTag(true); setTagInfo(null); setErroTag(null);
    fetchAuthJson<TagInfo>(`/api/products/duplicar-campanha?tag_conta=${encodeURIComponent(paraConta)}`)
      .then((d) => { if (vivo) { setTagInfo(d); if (!d.nossa) setCriarTag(true); } })
      .catch((e) => { if (vivo) setErroTag(String(e?.message || e)); })
      .finally(() => { if (vivo) setLendoTag(false); });
    return () => { vivo = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [aberto, paraConta, !!c]);

  // Mostra a campanha por dentro (tudo que será copiado) SEM criar nada e sem mexer na conta.
  const verCorpo = async () => {
    if (!c) return;
    setLendoCorpo(true); setErro(null);
    const r = await post('/api/products/duplicar-campanha', { product: produto, customer_id: c.customerId, campaign_id: c.campaignId, para_customer_id: paraConta || c.customerId, nome: nome.trim().length >= 4 ? nome : 'Previa da campanha', previa: true });
    const j = await r.json().catch(() => ({}));
    setLendoCorpo(false);
    if (!r.ok) { setErro(j.error || 'Não consegui ler a campanha.'); return; }
    setCorpo({ corpo: j.corpo, avisos: j.avisos || [] });
    setTipoCamp(String(j.tipo || ''));
    // Campos de ajuste: preenchidos uma vez por campanha escolhida (trocar a conta de destino não apaga o que você já editou).
    if (carregouDe.current !== escolhida) {
      carregouDe.current = escolhida;
      const est = (j.estrutura || []) as EstruturaOrig;
      setEstruturaOrig(est); setGrupos(gruposDaOriginal(est)); setCriativos([]);
      const lo = j.locais ? { paises: j.locais.paises || [], excluir: j.locais.excluir || [], idiomas: j.locais.idiomas || [] } as LocaisEd : null;
      setLocaisOrig(lo); setTrocarLocal(false); setLocais(lo || { paises: [], excluir: [], idiomas: [] });
      setUrlOrig(String(j.urlFinal || '')); setUrlFinal('');
    }
  };

  // Lê a campanha assim que é escolhida (e de novo se mudar a conta de destino: os avisos dependem dela).
  useEffect(() => { if (aberto && c) void verCorpo(); }, [escolhida, paraConta, aberto]); // eslint-disable-line react-hooks/exhaustive-deps

  const rotuloDe = (cr: Criativo, i: number) => cr.nome.trim() || `V${i + 1}`;
  const orcNum = Number(orcamento.replace(',', '.')) || 0;
  const teste = modo === 'teste';
  const contagem = contagemDoCorpo(corpo);
  const dg = tipoCamp === 'DEMAND_GEN';
  const nCampanhas = teste && estrategia === 'varias' ? Math.max(1, criativos.length) : 1;
  // O que falta para poder criar (aparece em vermelho acima do botão).
  const problemas = [
    ...(dg ? problemasDaEstrutura(grupos, teste, criativos) : []),
    ...(dg && trocarLocal && !locais.paises.length ? ['Escolha pelo menos um país em "Local e idioma".'] : []),
    ...(urlFinal.trim() && !urlValida(urlFinal) ? ['A página de destino nova está com o link incompleto.'] : []),
  ];
  const prontoTeste = problemas.length === 0;
  const nGruposNovos = dg ? grupos.length : contagem.nGrupos;
  const nAnunciosNovos = dg ? (teste ? grupos.length * (estrategia === 'varias' ? Math.min(1, criativos.length) : criativos.length) : grupos.reduce((t, g) => t + g.anuncios.length, 0)) : contagem.nAnuncios;
  const mudarModo = (m: 'igual' | 'teste') => {
    setModo(m); setConfirmando(false); setValidacao(null);
    if (!c) return;
    setNome(m === 'teste' ? `Teste de criativos — ${c.nome} — ${hoje()}` : `Cópia de ${c.nome} — ${hoje()}`);
  };
  // Corpo do pedido (o mesmo para criar e para só validar). No teste os vídeos vão sempre; na cópia, só se você mudou a lista.
  const pedido = (extra: Record<string, unknown> = {}): Record<string, unknown> => ({
    product: produto, customer_id: c!.customerId, campaign_id: c!.campaignId, para_customer_id: paraConta || c!.customerId, nome, orcamento, ativar,
    // Demand Gen: a estrutura montada na tela (grupos e anúncios) e, se escolhidos aqui, local e idioma.
    estrutura: tipoCamp === 'DEMAND_GEN' ? estruturaParaPedido(grupos, teste, criativos) : undefined,
    locais: tipoCamp === 'DEMAND_GEN' && trocarLocal ? locais : undefined,
    url_final: urlFinal.trim() || undefined, modo: teste ? 'teste' : 'igual', mercado: mercadoEscolhido || undefined,
    variar_textos: (outraConta || varias) && variarTexto && !mercadoEscolhido ? true : undefined,
    logo_ia: (outraConta || varias) && logoIA ? true : undefined,
    // Em várias contas a ação escolhida é de UMA conta só, então vale a tag nativa (META COMPRA). Sem ação escolhida, idem.
    ...(principal === 'manter' ? {} : principal === 'acao' && principalAcao && !(multi && !teste) ? { principal: 'acao', principal_acao_id: principalAcao } : principal === 'truetrack' ? { principal: 'truetrack' } : {}),
    ...(tipoCamp === 'DEMAND_GEN' ? (meta === 'acao' && metaAcao && !(multi && !teste) ? { meta: 'acao', meta_acao_id: metaAcao } : { meta: meta === 'padrao' ? 'padrao' : 'truetrack' }) : {}), gestor_id: gestorId || undefined, gestor_conta: gestorId && !destino?.gestorId && gestorNaConta ? true : undefined, ...extra,
  });
  // Escolha de QUAL CONVERSÃO FICA PRINCIPAL NA CONTA. `acoes`: as ações da conta de destino, quando é uma conta só.
  const blocoPrincipal = (acoes: TagInfo['acoes'] | null) => {
    const compras = (acoes || []).filter((a) => a.categoria === 'PURCHASE' && !a.nossa);
    const outrasPrincipais = compras.filter((a) => a.principal).map((a) => a.nome);
    const nossaJaPrincipal = !!acoes?.some((a) => a.nossa && a.principal);
    const opcoes: { k: 'truetrack' | 'acao' | 'manter'; t: string; s: string }[] = [
      { k: 'truetrack', t: 'Tag nativa + META COMPRA no lance (recomendado)', s: 'Cria/reaproveita a tag nativa "PFxxx - AUTO" + META COMPRA; as campanhas ativas usam essa meta e as metas padrão de compra são desmarcadas.' },
      ...(acoes && compras.length ? [{ k: 'acao' as const, t: 'Outra ação da conta como principal', s: 'Você escolhe qual; as outras de compra ficam secundárias.' }] : []),
      { k: 'manter', t: 'Não mexer', s: 'Deixa principal e secundária como estão hoje na conta.' },
    ];
    return (
      <div className="rounded-lg border border-white/10 p-2.5 space-y-2">
        <p className="text-[11px] font-semibold text-zinc-200">Conversão principal da conta (a que guia o lance)</p>
        {opcoes.map((o) => (
          <label key={o.k} className="flex items-start gap-2 text-[11px] text-zinc-300 cursor-pointer">
            <input type="radio" name="conversao-principal" checked={principal === o.k} onChange={() => { setPrincipal(o.k); setConfirmando(false); }} className="accent-[#005AE3] mt-0.5" />
            <span><b className="text-zinc-100">{o.t}</b><span className="block text-zinc-400">{o.s}</span></span>
          </label>
        ))}
        {principal === 'acao' && compras.length > 0 && (
          <select value={principalAcao} onChange={(e) => { setPrincipalAcao(e.target.value); setConfirmando(false); }} className={`${caixaInput} w-full`}>
            <option value="" className="bg-[#283046]">Escolha a ação que fica principal…</option>
            {compras.map((a) => <option key={a.id} value={a.id} className="bg-[#283046]">{a.nome}{a.principal ? ' · principal hoje' : ' · secundária hoje'}</option>)}
          </select>
        )}
        {principal === 'acao' && !principalAcao && <p className="text-[11px] text-amber-300">Sem ação escolhida, nada muda na conta.</p>}
        {principal !== 'manter' && <p className="text-[11px] text-amber-300/90">Isso vale para a conta inteira: as campanhas que já rodam nela também passam a otimizar pela conversão escolhida e podem oscilar por alguns dias.</p>}
      </div>
    );
  };

  // Escolha da META DE CONVERSÃO (só Demand Gen). `acoes`: as ações de compra da conta de destino, quando é uma conta só.
  const blocoMeta = (acoes: TagInfo['acoes'] | null) => {
    if (tipoCamp !== 'DEMAND_GEN') return null;
    const opcoes: { k: 'truetrack' | 'acao' | 'padrao'; t: string; s: string }[] = [
      { k: 'truetrack', t: 'META COMPRA (tag nativa)', s: 'A campanha otimiza pela tag nativa de compra da conta. Se a conta não tiver a tag nativa + META COMPRA, elas são criadas junto.' },
      ...(acoes ? [{ k: 'acao' as const, t: 'Ação da própria conta (meta personalizada)', s: 'Escolha uma conversão que já existe nesta conta.' }] : []),
      { k: 'padrao', t: 'Metas padrão da conta', s: 'Sem meta personalizada: usa as conversões principais da conta.' },
    ];
    const lista = (acoes || []).filter((a) => !a.nossa);
    return (
      <div className="rounded-lg border border-white/10 p-2.5 space-y-2">
        <p className="text-[11px] font-semibold text-zinc-200">Meta de conversão da campanha nova</p>
        {opcoes.map((o) => (
          <label key={o.k} className="flex items-start gap-2 text-[11px] text-zinc-300 cursor-pointer">
            <input type="radio" name="meta-conversao" checked={meta === o.k} onChange={() => { setMeta(o.k); setConfirmando(false); }} className="accent-[#005AE3] mt-0.5" />
            <span><b className="text-zinc-100">{o.t}</b><span className="block text-zinc-400">{o.s}</span></span>
          </label>
        ))}
        {meta === 'acao' && acoes && (
          lista.length === 0 ? <p className="text-[11px] text-amber-300">Esta conta não tem outra ação de conversão: use a tag nativa (META COMPRA) ou as metas padrão.</p> : (
            <select value={metaAcao} onChange={(e) => { setMetaAcao(e.target.value); setConfirmando(false); }} className={`${caixaInput} w-full`}>
              <option value="" className="bg-[#283046]">Escolha a ação de conversão…</option>
              {lista.map((a) => <option key={a.id} value={a.id} className="bg-[#283046]">{a.nome} · {CATEGORIA[a.categoria] || a.categoria}{a.principal ? ' · principal' : ''}</option>)}
            </select>
          )
        )}
        {meta === 'acao' && !metaAcao && lista.length > 0 && <p className="text-[11px] text-amber-300">Sem ação escolhida, a campanha vai com a tag nativa (META COMPRA).</p>}
      </div>
    );
  };

  // Pede ao Google para CONFERIR a criação (nada é criado). No modo "1 campanha por criativo" confere o primeiro criativo.
  const validar = async () => {
    if (!c) return;
    setValidando(true); setValidacao(null); setErro(null);
    const r = await post('/api/products/duplicar-campanha', pedido({ validar: true, ...(multi && !teste && contas.find((k) => destSel.has(k.customerId)) ? { para_customer_id: contas.find((k) => destSel.has(k.customerId))!.customerId } : {}), ...(teste && estrategia === 'varias' && criativos[0] ? { estrutura: estruturaParaPedido(grupos, true, [{ ...criativos[0], nome: rotuloDe(criativos[0], 0) }]) } : {}) }));
    const j = await r.json().catch(() => ({}));
    setValidando(false);
    setValidacao(r.ok ? `✓ O Google aceitou a criação (${j.resumo || 'ok'}).${j.nadaCriado ? ' Nada foi criado.' : ''}` : `✗ O Google recusou: ${j.error || 'erro'}`);
  };

  // Várias contas de uma vez: UMA por vez, com pausa aleatória entre cada — ritmo humanizado (pedido do dono,
  // 18/10): criar tudo de uma vez ou em paralelo tem "cara de bot" para o Google. Sem aviso individual; no fim
  // sai UM resumo no grupo.
  const varias = multi && !teste;
  const alvos = contas.filter((k) => destSel.has(k.customerId));
  const esperar = (ms: number) => new Promise((res) => setTimeout(res, ms));
  const pausaHumana = () => 4_000 + Math.random() * 7_000; // 4 a 11s — perceptível, mas sem travar o gestor
  const criarVarias = async () => {
    if (!c) return;
    setConfirmando(false); setCriando(true); setErro(null);
    const ok: string[] = [], falhas: string[] = [], avisos: string[] = [];
    for (let i = 0; i < alvos.length; i++) {
      if (i > 0) await esperar(pausaHumana());
      const k = alvos[i];
      const r = await post('/api/products/duplicar-campanha', pedido({ para_customer_id: k.customerId, criar_tag: !k.temTag && criarTag, sem_aviso: true, gestor_conta: undefined }));
      const j = await r.json().catch(() => ({}));
      if (r.ok) { ok.push(k.label); for (const a of (j.avisos || []) as string[]) if (!avisos.includes(a)) avisos.push(a); }
      else falhas.push(`${k.label}: ${j.error || 'erro'}`);
    }
    let avisou = false;
    if (ok.length) avisou = await post('/api/products/duplicar-resumo', { origem: c.conta, nome, contas: ok, erros: falhas.length, ativar }).then((r) => r.json()).then((j) => !!j.ok).catch(() => false);
    setCriando(false);
    if (falhas.length) setErro(`${falhas.length} conta(s) com erro — ${falhas.slice(0, 3).join(' | ')}${falhas.length > 3 ? ' …' : ''}`);
    if (ok.length) {
      setFeito({ nome: `${ok.length} cópia(s)`, ativar, avisouGrupo: avisou, conta: ok.join(', '), avisos, tipoRotulo: tipoCamp === 'SEARCH' ? 'Pesquisa' : 'Demand Gen', resumo: `R$ ${orcamento}/dia cada`, tag: null, conferencia: null });
      onCriado?.();
    }
  };

  const criar = async () => {
    if (!c || !nome.trim() || !prontoTeste) return;
    if (varias && alvos.length === 0) return;
    if (!confirmando) { setConfirmando(true); return; }
    if (varias) { await criarVarias(); return; }
    setConfirmando(false); setCriando(true); setErro(null);
    if (teste && estrategia === 'varias') {
      // 1 campanha por criativo: uma chamada por vídeo. A TAG só na primeira (depois ela já existe na conta).
      const criadas: string[] = [], avisos: string[] = [], difs: string[] = [];
      let tag: Tag = null, avisou = true;
      for (let i = 0; i < criativos.length; i++) {
        const nomeI = `${nome} — ${rotuloDe(criativos[i], i)}`;
        const r = await post('/api/products/duplicar-campanha', pedido({ nome: nomeI, estrutura: estruturaParaPedido(grupos, true, [{ ...criativos[i], nome: rotuloDe(criativos[i], i) }]), criar_tag: i === 0 && semTag && criarTag }));
        const j = await r.json().catch(() => ({}));
        if (!r.ok) {
          setCriando(false);
          setErro(`${criadas.length ? `Criei ${criadas.length} de ${criativos.length}. ` : ''}Parou em "${nomeI}": ${j.error || 'erro'}`);
          if (criadas.length) onCriado?.();
          return;
        }
        criadas.push(nomeI);
        for (const a of (j.avisos || []) as string[]) if (!avisos.includes(a)) avisos.push(a);
        if (j.tag && !tag) tag = j.tag;
        if (!j.avisouGrupo) avisou = false;
        if (j.conferencia && !j.conferencia.identica) for (const d of j.conferencia.diferencas as string[]) difs.push(`${nomeI}: ${d}`);
      }
      setCriando(false);
      setFeito({ nome: `${criadas.length} campanhas`, ativar, avisouGrupo: avisou, conta: destino?.label || paraConta, avisos, tipoRotulo: 'Demand Gen', resumo: `${criadas.map((n) => n.split(' — ').pop()).join(', ')} · R$ ${orcamento}/dia cada`, tag, conferencia: { identica: difs.length === 0, diferencas: difs } });
      onCriado?.();
      return;
    }
    const r = await post('/api/products/duplicar-campanha', pedido({ criar_tag: semTag && criarTag }));
    const j = await r.json().catch(() => ({}));
    setCriando(false);
    if (!r.ok) { setErro(j.error || 'Não consegui duplicar.'); return; }
    setFeito({ nome: j.nome, ativar: j.ativar, avisouGrupo: j.avisouGrupo, conta: j.conta, avisos: j.avisos || [], tipoRotulo: j.tipo === 'SEARCH' ? 'Pesquisa' : 'Demand Gen', resumo: j.resumo || '', tag: j.tag || null, conferencia: j.conferencia || null });
    onCriado?.();
  };

  return (
    <>
      <button onClick={() => { setAberto(true); setFeito(null); }} className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/10 text-zinc-100 text-xs font-semibold cursor-pointer"><Copy className="w-3.5 h-3.5" /> Duplicar campanha</button>
      {/* Mesmo motor do Duplicar, só que já abre no padrão (várias contas, logo e título variados) — pedido do dono, 18/10. */}
      <button onClick={() => { setAberto(true); setFeito(null); setLogoIA(true); setVariarTexto(true); setMulti(true); }} className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#005AE3] text-white text-xs font-semibold cursor-pointer"><Rocket className="w-3.5 h-3.5" /> Subir campanha</button>
      {aberto && (
        <>
          <div className="fixed inset-0 bg-black/50 z-40" onClick={() => setAberto(false)} />
          <aside className="fixed right-0 top-0 h-full w-full max-w-lg z-50 bg-[#161D31] border-l border-white/10 shadow-2xl flex flex-col">
            <div className="flex items-center gap-2 px-5 py-4 border-b border-white/8">
              <h3 className="text-sm font-semibold text-zinc-100 flex-1">{teste ? 'Teste de criativos' : 'Duplicar campanha'} — {rotulo}</h3>
              <button onClick={() => setAberto(false)} className="text-zinc-400 hover:text-white cursor-pointer"><X className="w-4 h-4" /></button>
            </div>
            <div className="flex-1 overflow-y-auto p-5 space-y-4">
              {feito ? (
                <div className="rounded-lg border border-[#E4E6EB]/30 bg-[#E4E6EB]/5 p-4 space-y-2">
                  <p className="text-sm text-zinc-100">✓ {teste ? 'Teste criado' : 'Duplicada'} ({feito.tipoRotulo}): <b>{feito.nome}</b> na conta <b>{feito.conta}</b>{feito.resumo ? <span className="text-zinc-400"> · {feito.resumo}</span> : null}</p>
                  {feito.tag && <p className="text-xs text-emerald-300">{feito.tag.criada ? '✓ Tag nativa + META COMPRA criada nesta conta' : '✓ Tag nativa + META COMPRA já existia nesta conta'}.</p>}
                  <p className="text-xs text-zinc-300">{feito.ativar ? 'Ativa — o Google ainda vai aprovar os anúncios (minutos a horas); só gasta depois disso.' : 'Criada pausada. Revise no Google Ads e ative quando quiser.'}</p>
                  {feito.conferencia && (feito.conferencia.identica
                    ? <p className="text-xs text-emerald-300">✓ Conferida: a campanha nova foi relida no Google e está idêntica ao que era para ser criado (nome e orçamento à parte).</p>
                    : <div className="rounded-lg border border-amber-400/30 bg-amber-500/5 p-2.5 space-y-1"><p className="text-xs text-amber-300 font-semibold">⚠ A conferência achou {feito.conferencia.diferencas.length} diferença(s) — confira no Google Ads:</p><ul className="text-[11px] text-amber-200/90 list-disc pl-4 space-y-0.5">{feito.conferencia.diferencas.map((d) => <li key={d} className="break-words">{d}</li>)}</ul></div>)}
                  {feito.avisos.length > 0 && <ul className="text-xs text-amber-300 list-disc pl-4 space-y-0.5">{feito.avisos.map((a) => <li key={a}>{a}</li>)}</ul>}
                  <p className="text-xs text-zinc-400">{feito.avisouGrupo ? 'Grupo do WhatsApp avisado.' : 'Não consegui avisar o grupo (ponte do WhatsApp fora) — a campanha foi criada normalmente.'}</p>
                  <button onClick={() => setFeito(null)} className="text-xs text-[#E4E6EB] cursor-pointer">duplicar outra</button>
                </div>
              ) : (
                <>
                  <p className="text-[11px] text-zinc-500">Copia tudo da campanha escolhida: lance, orçamento, local, idioma, canais, público e anúncios. Nos passos abaixo você ajusta o que quiser (página, local, grupos e vídeos). Duplica Demand Gen e Pesquisa; os outros tipos estão em espera.</p>

                  <Passo n={1} titulo="Campanha a duplicar" selo={c && corpo ? { texto: `${contagem.nGrupos} grupo(s) · ${contagem.nAnuncios} anúncio(s)`, tom: 'neutro' } : undefined}>
                    <select value={escolhida} onChange={(e) => setEscolhida(e.target.value)} className={`${caixaInput} w-full cursor-pointer`}>
                      <option value="">Escolha…</option>
                      {!campanhas && <option disabled>Carregando…</option>}
                      {campanhas && campanhas.length === 0 && <option disabled>Nenhuma campanha ligada a {rotulo}</option>}
                      {campanhas?.map((x) => <option key={`${x.customerId}:${x.campaignId}`} value={`${x.customerId}:${x.campaignId}`} disabled={!x.suportada} className="bg-[#283046]">{x.contaSuspensa ? '⛔ suspensa · ' : ''}{x.conta}{x.semProduto ? ' (conta sem produto)' : ''} · [{x.tipoRotulo}] {x.nome}{x.suportada ? '' : ' — ' + (x.motivo || 'em espera')}</option>)}
                    </select>
                    <div className="flex flex-wrap items-center gap-2">
                      <button type="button" onClick={() => void carregar(true)} disabled={buscando} className="text-[11px] px-2.5 py-1.5 rounded-lg border border-white/15 text-zinc-200 hover:text-white cursor-pointer disabled:opacity-40">{buscando ? 'Buscando no Google…' : 'Buscar campanhas novas no Google'}</button>
                      <span className="text-[11px] text-zinc-500">Não achou a campanha? Ela pode ter sido criada há pouco, ou a conta acabou de ser conectada.</span>
                    </div>
                    {avisoBusca && <p className="text-[11px] text-zinc-300">{avisoBusca}</p>}
                    {suspensasFora && (
                      <p className="text-[11px] text-amber-300 flex gap-1.5 rounded-lg border border-amber-400/30 bg-amber-500/5 p-2.5"><AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" /> <span><b>{suspensasFora.campanhas} campanha(s) de {suspensasFora.contas} conta(s) suspensa(s) não aparecem aqui.</b> Subir em outra conta a campanha de uma conta que caiu é tratado pelo Google como contornar a suspensão e costuma derrubar a conta nova. Corrija a causa (ou peça a revisão) e duplique a partir de uma conta ativa.</span></p>
                    )}
                    {c && tipoCamp === 'DEMAND_GEN' && (
                      <div className="rounded-lg border border-white/10 bg-[#161D31] p-1 flex gap-1" role="tablist">
                        {([['igual', 'Duplicar igual', 'copia a campanha como está'], ['teste', 'Teste de criativos', 'a mesma campanha com vídeos novos']] as const).map(([k, r, sub]) => (
                          <button key={k} type="button" role="tab" aria-selected={modo === k} onClick={() => mudarModo(k)} className={`flex-1 px-3 py-2 rounded-md text-left cursor-pointer ${modo === k ? 'bg-[#E4E6EB]/15' : 'hover:bg-white/5'}`}>
                            <span className={`block text-xs font-semibold ${modo === k ? 'text-[#E4E6EB]' : 'text-zinc-300'}`}>{r}</span>
                            <span className="block text-[10px] text-zinc-500">{sub}</span>
                          </button>
                        ))}
                      </div>
                    )}
                    {c && (
                      <div className="space-y-2">
                        <button type="button" onClick={() => setMostrarCorpo((v) => !v)} disabled={!corpo && lendoCorpo} className="text-xs px-3 py-2 rounded-lg border border-white/15 text-zinc-200 hover:text-white cursor-pointer disabled:opacity-40">
                          {!corpo && lendoCorpo ? 'Lendo a campanha…' : mostrarCorpo ? 'Esconder a campanha por dentro' : 'Ver a campanha por dentro (tudo que será copiado)'}
                        </button>
                        {corpo && mostrarCorpo && <CorpoAgrupado corpo={corpo} />}
                      </div>
                    )}
                  </Passo>

                  {c && (
                    <>
                      <Passo n={2} titulo={varias ? 'Para quais contas' : 'Para qual conta'} selo={outraConta && !varias ? { texto: 'outra conta', tom: 'aviso' } : undefined}>
                        {!varias && (
                          <select value={paraConta} onChange={(e) => { setParaConta(e.target.value); setConfirmando(false); }} className={`${caixaInput} w-full cursor-pointer`}>
                            {contas.map((k) => <option key={k.customerId} value={k.customerId} className="bg-[#283046]">{k.label}{k.customerId === c.customerId ? ' (mesma conta)' : k.doProduto ? '' : ' (ainda sem campanha deste produto)'}</option>)}
                          </select>
                        )}
                        {!teste && (
                          <label className="flex items-center gap-2 text-[11px] text-zinc-400 cursor-pointer">
                            <input type="checkbox" checked={multi} onChange={(e) => { setMulti(e.target.checked); setConfirmando(false); setValidacao(null); }} className="accent-[#005AE3]" /> Duplicar em várias contas de uma vez
                          </label>
                        )}
                        {varias && (
                          <div className="space-y-2">
                            <div className="flex flex-wrap items-center gap-2 text-[11px] text-zinc-400">
                              Escolher as primeiras
                              <input value={qtdContas} onChange={(e) => setQtdContas(e.target.value.replace(/\D/g, ''))} inputMode="numeric" className="w-12 bg-white/5 border border-white/10 rounded-md px-2 py-1 text-center text-zinc-100" aria-label="Quantidade de contas" />
                              contas
                              <button type="button" onClick={() => { setDestSel(new Set(contas.slice(0, Math.min(40, Number(qtdContas) || 0)).map((k) => k.customerId))); setConfirmando(false); }} className="px-2 py-1 rounded-md bg-white/8 text-zinc-200 cursor-pointer">aplicar</button>
                              <button type="button" onClick={() => { setDestSel(new Set()); setConfirmando(false); }} className="text-zinc-500 hover:text-zinc-300 cursor-pointer">limpar</button>
                            </div>
                            <div className="max-h-44 overflow-y-auto rounded-lg border border-white/10 divide-y divide-white/5">
                              {contas.map((k) => (
                                <label key={k.customerId} className="flex items-center gap-2 px-2.5 py-1.5 text-[12px] text-zinc-200 cursor-pointer hover:bg-white/[0.03]">
                                  <input type="checkbox" checked={destSel.has(k.customerId)} onChange={() => { setDestSel((s) => { const n = new Set(s); n.has(k.customerId) ? n.delete(k.customerId) : n.add(k.customerId); return n; }); setConfirmando(false); }} className="accent-[#005AE3]" />
                                  <span className="truncate flex-1">{k.label}</span>
                                  {!k.temTag && <span className="text-[10px] text-amber-300">sem tag nativa</span>}
                                </label>
                              ))}
                            </div>
                            <p className="text-[11px] text-zinc-500">{alvos.length} conta(s) × R$ {orcamento || 0}/dia = R$ {(orcNum * alvos.length).toFixed(0)}/dia no total (todas nascem pausadas).</p>
                          </div>
                        )}
                        <CaixaFiltro rotulo="Gestor responsável (aparece no aviso do grupo)" className="w-full">
                          <select value={gestorId} onChange={(e) => setGestorId(e.target.value)} className={`${caixaInput} w-full cursor-pointer`}>
                            <option value="" className="bg-[#283046]">{destino?.gestorId ? 'O gestor cadastrado nesta conta' : 'Sem gestor'}</option>
                            {gestores.map((g) => <option key={g.id} value={g.id} className="bg-[#283046]">{g.nome}{g.id === destino?.gestorId ? ' (da conta)' : ''}</option>)}
                          </select>
                          {gestorId && !destino?.gestorId && (
                            <label className="mt-1.5 flex items-center gap-2 text-[11px] text-zinc-400 cursor-pointer"><input type="checkbox" checked={gestorNaConta} onChange={(e) => setGestorNaConta(e.target.checked)} className="accent-[#005AE3]" /> Esta conta ainda não tem gestor: cadastrar este como o gestor dela</label>
                          )}
                        </CaixaFiltro>
                        {outraConta && !varias && (
                          <p className="text-[11px] text-amber-300 flex gap-1.5"><AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" /> Em outra conta o painel recria o público (idade, gênero…), a chamada para ação e o logo. Só listas de remarketing e públicos personalizados não vão (são da conta de origem: a prévia avisa). Nasce pausada pra você revisar antes de ativar.</p>
                        )}
                        {(outraConta || varias) && (
                          <div className="rounded-lg border border-white/10 p-2.5 space-y-2">
                            <p className="text-[11px] font-semibold text-zinc-200">Variar entre contas (recomendado)</p>
                            <label className="flex items-start gap-2 text-[11px] text-zinc-300 cursor-pointer">
                              <input type="checkbox" checked={logoIA} onChange={(e) => { setLogoIA(e.target.checked); setConfirmando(false); }} className="accent-[#005AE3] mt-0.5" />
                              <span>Gerar um logo novo com IA (gratuito) — pra não repetir a mesma imagem em todas as contas.</span>
                            </label>
                            <label className="flex items-start gap-2 text-[11px] text-zinc-300 cursor-pointer">
                              <input type="checkbox" checked={variarTexto} onChange={(e) => { setVariarTexto(e.target.checked); setConfirmando(false); }} className="accent-[#005AE3] mt-0.5" disabled={!!mercadoEscolhido} />
                              <span>Variar um pouco o título e o nome da empresa com IA — mantém a promessa, só não fica 100% idêntico{mercadoEscolhido ? ' (desligado: o mercado escolhido já reescreve o texto)' : ''}.</span>
                            </label>
                            <CaixaFiltro rotulo="Mercado (opcional — troca local e idioma de uma vez)" className="w-full">
                              <select value={mercadoEscolhido} onChange={(e) => { setMercadoEscolhido(e.target.value); setConfirmando(false); }} className={`${caixaInput} w-full cursor-pointer`}>
                                <option value="" className="bg-[#283046]">Mesmo mercado da original</option>
                                {MERCADOS.map((m) => <option key={m.codigo} value={m.codigo} className="bg-[#283046]">{m.bandeira} {m.rotulo}</option>)}
                              </select>
                            </CaixaFiltro>
                          </div>
                        )}
                      </Passo>

                      {varias ? (
                        <Passo n={3} titulo="Conversão (tag nativa (META COMPRA))" selo={alvos.length === 0 ? { texto: 'escolha as contas', tom: 'neutro' } : alvos.some((k) => !k.temTag) ? { texto: criarTag ? `vai criar em ${alvos.filter((k) => !k.temTag).length} conta(s)` : `${alvos.filter((k) => !k.temTag).length} conta(s) sem tag nativa`, tom: criarTag ? 'aviso' : 'erro' } : { texto: '✓ todas com tag nativa', tom: 'ok' }}>
                          {alvos.some((k) => !k.temTag) ? (
                            <label className="flex items-start gap-2 text-[11px] text-zinc-300 cursor-pointer"><input type="checkbox" checked={criarTag} onChange={(e) => { setCriarTag(e.target.checked); setConfirmando(false); }} className="accent-[#005AE3] mt-0.5" /> <span>Criar a tag nativa (META COMPRA) nas {alvos.filter((k) => !k.temTag).length} conta(s) que ainda não têm. Sem ela a campanha nova não otimiza pelas compras.</span></label>
                          ) : <p className="text-[11px] text-zinc-400">{alvos.length ? 'Todas as contas escolhidas já têm a tag nativa (META COMPRA).' : 'Escolha as contas no passo 2 para ver o estado da TAG.'}</p>}
                          {blocoPrincipal(null)}
                          {blocoMeta(null)}
                        </Passo>
                      ) : (
                        <Passo n={3} titulo={`Conversão (tag nativa (META COMPRA))${tagInfo ? ' — ' + tagInfo.conta : ''}`} selo={lendoTag ? { texto: 'lendo no Google…', tom: 'neutro' } : erroTag ? { texto: 'não consegui ler', tom: 'erro' } : tagInfo ? (tagInfo.nossa ? { texto: '✓ tag nativa pronta', tom: 'ok' } : criarTag ? { texto: 'vai criar a tag nativa', tom: 'aviso' } : { texto: 'conta sem tag nativa', tom: 'erro' }) : undefined}>
                          {lendoTag && <p className="text-[11px] text-zinc-500">Lendo as conversões no Google Ads…</p>}
                          {erroTag && <p className="text-[11px] text-red-400 break-words">Não consegui ler as conversões desta conta: {erroTag}</p>}
                          {erroTag && !tagInfo && !!destino && !destino.temTag && (
                            <label className="flex items-start gap-2 text-[11px] text-zinc-300 cursor-pointer rounded-lg border border-amber-400/30 bg-amber-500/5 p-2.5">
                              <input type="checkbox" checked={criarTag} onChange={(e) => { setCriarTag(e.target.checked); setConfirmando(false); }} className="accent-[#005AE3] mt-0.5" />
                              <span className="space-y-1 block">
                                <b className="block">Criar a tag nativa (META COMPRA) nesta conta (recomendado).</b>
                                <span className="block">O painel sabe que esta conta ainda não tem a tag nativa + META COMPRA. Marcado, ela é criada junto com a campanha, no mesmo clique. Se a leitura acima continuar falhando, a criação falha também, e a mensagem vermelha diz o motivo.</span>
                              </span>
                            </label>
                          )}
                          {tagInfo && (
                            <>
                              {tagInfo.nossa ? (
                                <div className="space-y-1">
                                  <p className="text-[11px] text-emerald-300">✓ A tag nativa + META COMPRA já existe nesta conta: a campanha nova otimiza por ela.</p>
                                  {tagInfo.foraDoPadrao && <p className="text-[11px] text-amber-300">Configuração antiga (uma venda por clique, janela de 30 dias). Ao criar, se a conta ainda não gasta, o painel atualiza para o padrão (todas as vendas por clique, 90 dias); em conta que já gasta ele não mexe e avisa.</p>}
                                </div>
                              ) : (
                                <label className="flex items-start gap-2 text-[11px] text-zinc-300 cursor-pointer rounded-lg border border-amber-400/30 bg-amber-500/5 p-2.5">
                                  <input type="checkbox" checked={criarTag} onChange={(e) => { setCriarTag(e.target.checked); setConfirmando(false); }} className="accent-[#005AE3] mt-0.5" />
                                  <span className="space-y-1 block">
                                    <b className="block">Criar a tag nativa (META COMPRA) nesta conta (recomendado).</b>
                                    <span className="block">É ela que devolve ao Google cada venda que veio do anúncio, com o clique de origem — assim o Google aprende e otimiza a campanha. Conta nova sem ela até roda, mas às cegas.</span>
                                    <span className="block text-zinc-400">O painel cria só a ação de conversão desta conta. O script do site e o webhook do pagamento são do produto e não mudam. {tagInfo.motivo}{tagInfo.regra === 'secundaria' ? ' Como já há uma compra principal, a nossa registra as vendas mas ainda não guia o lance: quando ela contar pelo menos 80% das vendas, use "Deixar só a nossa guiando" em Conversões no Google.' : ''}</span>
                                    <a href="/dashboard/geral/integracoes?aba=contas" className="block text-[#E4E6EB] underline" onClick={(e) => e.stopPropagation()}>Passo a passo completo: Geral → Integrações → tag nativa (META COMPRA)</a>
                                  </span>
                                </label>
                              )}
                              <details className="group">
                                <summary className="text-[11px] text-zinc-400 cursor-pointer select-none hover:text-zinc-200">Ver as {tagInfo.acoes.length} conversão(ões) que a conta tem hoje</summary>
                                {tagInfo.acoes.length === 0 ? <p className="mt-1.5 text-[11px] text-zinc-500">Esta conta não tem nenhuma ação de conversão ainda (conta nova).</p> : (
                                  <ul className="mt-1.5 space-y-1">
                                    {tagInfo.acoes.slice(0, 12).map((a) => (
                                      <li key={a.id} className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px]">
                                        <span className={a.nossa ? 'text-[#E4E6EB] font-medium' : 'text-zinc-300'}>{a.nossa ? '★ ' : ''}{a.nome}</span>
                                        <span className="text-zinc-500">{CATEGORIA[a.categoria] || a.categoria} · {TIPO_ACAO[a.tipo] || a.tipo.toLowerCase()}</span>
                                        <span className={a.principal ? 'px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-300' : 'px-1.5 py-0.5 rounded bg-white/5 text-zinc-400'}>{a.principal ? 'principal' : 'secundária'}</span>
                                      </li>
                                    ))}
                                    {tagInfo.acoes.length > 12 && <li className="text-[11px] text-zinc-500">+ {tagInfo.acoes.length - 12} outra(s)</li>}
                                  </ul>
                                )}
                              </details>
                            </>
                          )}
                          {blocoPrincipal(tagInfo ? tagInfo.acoes : null)}
                          {blocoMeta(tagInfo ? tagInfo.acoes : null)}
                        </Passo>
                      )}

                      {corpo && (
                        <>
                          <Passo n={4} titulo="Nome e orçamento">
                            <CaixaFiltro rotulo={teste && estrategia === 'varias' ? 'Nome-base (cada campanha recebe o nome do criativo no fim)' : 'Nome da nova campanha'} className="w-full">
                              <input value={nome} onChange={(e) => setNome(e.target.value)} className={`${caixaInput} w-full`} />
                            </CaixaFiltro>
                            <CaixaFiltro rotulo={teste && estrategia === 'varias' ? 'Orçamento por dia de CADA campanha (R$)' : 'Orçamento por dia (R$)'} className="w-full">
                              <input value={orcamento} onChange={(e) => setOrcamento(e.target.value)} inputMode="decimal" className={`${caixaInput} w-full`} />
                            </CaixaFiltro>
                            <label className="flex items-center gap-2 text-xs text-zinc-300 cursor-pointer"><input type="checkbox" checked={ativar} onChange={(e) => setAtivar(e.target.checked)} className="accent-[#005AE3]" /> Ativar ao criar (padrão: nasce pausada pra você revisar antes)</label>
                          </Passo>

                          <Passo n={5} titulo="Página de destino (domínio)" selo={urlFinal.trim() ? (urlValida(urlFinal) ? { texto: 'página trocada', tom: 'aviso' } : { texto: 'link incompleto', tom: 'erro' }) : { texto: 'igual à original', tom: 'neutro' }}>
                            <CampoDestino key={escolhida} original={urlOrig} valor={urlFinal} onChange={(v) => { setUrlFinal(v); setConfirmando(false); }} />
                          </Passo>

                          {dg && (
                            <Passo n={6} titulo="Local e idioma" selo={trocarLocal ? (locais.paises.length ? { texto: `${locais.paises.length} país(es) · ${locais.idiomas.length || 'todos os'} idioma(s)`, tom: 'aviso' } : { texto: 'escolha um país', tom: 'erro' }) : { texto: 'igual à original', tom: 'neutro' }}>
                              <EditorLocais original={locaisOrig} trocar={trocarLocal} onTrocar={(v) => { setTrocarLocal(v); setConfirmando(false); }} valor={locais} onChange={(v) => { setLocais(v); setConfirmando(false); }} />
                            </Passo>
                          )}

                          {dg && teste && (
                            <Passo n={7} titulo="Criativos do teste" selo={criativos.length ? { texto: `${criativos.length} criativo(s)`, tom: 'ok' } : { texto: 'cole os links', tom: 'erro' }}>
                              <EditorCriativos valor={criativos} onChange={(v) => { setCriativos(v); setConfirmando(false); }} />
                              <div className="grid grid-cols-2 gap-2">
                                {([['uma', '1 campanha, N anúncios', 'usa 1 orçamento; o Google tende a favorecer 1 ou 2 anúncios'], ['varias', '1 campanha por criativo', 'teste mais justo: cada criativo gasta a sua verba']] as const).map(([k, r, sub]) => (
                                  <button key={k} type="button" onClick={() => { setEstrategia(k); setConfirmando(false); }} className={`text-left p-2 rounded-lg border cursor-pointer ${estrategia === k ? 'border-[#E4E6EB]/50 bg-[#E4E6EB]/5' : 'border-white/10 hover:border-white/25'}`}>
                                    <span className={`block text-[11px] font-semibold ${estrategia === k ? 'text-[#E4E6EB]' : 'text-zinc-200'}`}>{r}</span>
                                    <span className="block text-[10px] text-zinc-500">{sub}</span>
                                  </button>
                                ))}
                              </div>
                              <p className="text-[11px] text-zinc-500">{estrategia === 'varias' ? `${nCampanhas} campanha(s) × R$ ${orcamento || 0}/dia = R$ ${(orcNum * nCampanhas).toFixed(0)}/dia no total.` : `1 campanha com ${criativos.length} criativo(s) em cada grupo · R$ ${orcamento || 0}/dia.`} Textos, público e lance vêm da original.</p>
                            </Passo>
                          )}

                          {dg && (
                            <Passo n={teste ? 8 : 7} titulo={teste ? 'Grupos de anúncios do teste' : 'Grupos e anúncios'} selo={{ texto: `${nGruposNovos} grupo(s)${teste ? '' : ` · ${nAnunciosNovos} anúncio(s)`}`, tom: 'neutro' }}>
                              <EditorGrupos valor={grupos} onChange={(v) => { setGrupos(v); setConfirmando(false); }} original={estruturaOrig} teste={teste} nCriativos={estrategia === 'varias' ? Math.min(1, criativos.length) : criativos.length} />
                              <button type="button" onClick={() => { setGrupos(gruposDaOriginal(estruturaOrig)); setConfirmando(false); }} className="text-[11px] text-zinc-400 hover:text-white cursor-pointer">voltar os grupos {teste ? '' : 'e anúncios '}ao que era na original</button>
                            </Passo>
                          )}
                        </>
                      )}
                    </>
                  )}
                  {erro && <p className="text-xs text-red-400">{erro}</p>}
                </>
              )}
            </div>
            {!feito && (
              <div className="p-5 border-t border-white/8 space-y-2">
                {!confirmando && c && corpo && (
                  <div className="rounded-lg border border-white/10 bg-[#1E263B] p-2.5 space-y-0.5">
                    <p className="text-[11px] font-semibold text-zinc-200">O que vai acontecer</p>
                    <p className="text-[11px] text-zinc-400">• Cria <b className="text-zinc-200">{nome || '…'}</b> {varias ? `em ${alvos.length} conta(s)` : <>na conta <b className="text-zinc-200">{destino?.label || paraConta}</b></>} · {ativar ? 'ATIVA na hora' : 'nasce pausada'}</p>
                    <p className="text-[11px] text-zinc-400">• R$ {orcamento || 0}/dia{varias ? ' em cada' : nCampanhas > 1 ? ` em cada (R$ ${(orcNum * nCampanhas).toFixed(0)}/dia no total)` : ''} · {nGruposNovos} grupo(s) e {nAnunciosNovos} anúncio(s){nCampanhas > 1 ? ' em cada campanha' : ''}</p>
                    {urlFinal.trim() && urlValida(urlFinal) && <p className="text-[11px] text-amber-300 break-all">• Página de destino nova: {urlFinal.trim()}</p>}
                    {dg && trocarLocal && locais.paises.length > 0 && <p className="text-[11px] text-amber-300">• Local e idioma: {resumoLocais(locais)}</p>}
                    <p className={`text-[11px] ${varias ? (alvos.some((k) => !k.temTag) ? (criarTag ? 'text-amber-300' : 'text-red-300') : 'text-emerald-300') : lendoTag ? 'text-zinc-500' : erroTag ? 'text-red-300' : semTag ? (criarTag ? 'text-amber-300' : 'text-red-300') : 'text-emerald-300'}`}>• tag nativa (META COMPRA): {varias ? (alvos.some((k) => !k.temTag) ? (criarTag ? 'será criada nas contas que não têm' : 'contas sem tag nativa ficam sem otimizar') : 'já existe em todas') : lendoTag ? 'conferindo no Google…' : erroTag ? 'não consegui conferir (veja o passo 3)' : semTag ? (criarTag ? 'será criada nesta conta' : 'conta fica SEM a TAG: não otimiza pelas suas vendas') : 'já existe na conta'}</p>
                  </div>
                )}
                {confirmando && c && (
                  varias ? <p className="text-[11px] text-zinc-300">Vai criar <b>{alvos.length} cópia(s)</b> de <b>{nome}</b> (uma em cada conta escolhida), R$ {orcamento}/dia cada (total R$ {(orcNum * alvos.length).toFixed(0)}/dia), {ativar ? 'ATIVAS na hora' : 'todas pausadas'}. Sai um resumo só no grupo do WhatsApp.</p> :
                  <p className="text-[11px] text-zinc-300">Vai criar {nCampanhas > 1 ? <><b>{nCampanhas} campanhas</b> (uma por criativo)</> : <b>{nome}</b>} na conta <b>{destino?.label || paraConta}</b>, R$ {orcamento}/dia{nCampanhas > 1 ? ` cada (total R$ ${(orcNum * nCampanhas).toFixed(0)}/dia)` : ''}, {ativar ? 'ATIVA na hora' : 'pausada'}.{semTag && criarTag ? ' Também vai criar a tag nativa (META COMPRA) nessa conta.' : ''}{semTag && !criarTag ? ' A conta segue SEM a tag nativa (META COMPRA): a campanha não vai otimizar pelas suas vendas.' : ''} O grupo do WhatsApp será avisado.</p>
                )}
                {c && corpo && problemas.length > 0 && <ul className="text-[11px] text-red-400 space-y-0.5">{problemas.slice(0, 4).map((p) => <li key={p}>• {p}</li>)}</ul>}
                {c && (
                  <button onClick={validar} disabled={validando || criando || !nome.trim() || !prontoTeste} className="w-full py-2 rounded-lg border border-white/15 text-xs text-zinc-200 hover:text-white cursor-pointer disabled:opacity-40">
                    {validando ? 'Validando com o Google…' : 'Validar com o Google (não cria nada)'}
                  </button>
                )}
                {validacao && <p className={`text-[11px] break-words ${validacao.startsWith('✓') ? 'text-emerald-300' : 'text-red-400'}`}>{validacao}</p>}
                <button onClick={criar} disabled={criando || !c || !nome.trim() || !prontoTeste || !(Number(orcamento.replace(',', '.')) > 0) || (varias && alvos.length === 0)} className={`w-full py-2.5 rounded-lg text-sm font-semibold cursor-pointer disabled:opacity-40 ${confirmando ? 'bg-amber-400 text-[#161D31]' : 'bg-[#005AE3] text-white'}`}>
                  {criando ? (teste ? 'Criando o teste no Google Ads…' : 'Duplicando no Google Ads…') : confirmando ? 'Confirmar' : teste ? (nCampanhas > 1 ? `Criar ${nCampanhas} campanhas de teste` : `Criar teste (${criativos.length} criativo${criativos.length === 1 ? '' : 's'})`) : varias ? (alvos.length ? `Duplicar em ${alvos.length} conta(s)` : 'Escolha as contas acima') : outraConta ? `Duplicar para ${destino?.label || 'outra conta'}` : 'Duplicar campanha'}
                </button>
                {confirmando && <button onClick={() => setConfirmando(false)} className="w-full text-xs text-zinc-400 hover:text-white cursor-pointer">cancelar</button>}
              </div>
            )}
          </aside>
        </>
      )}
    </>
  );
}
