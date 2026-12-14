'use client';

import { useCallback, useEffect, useState } from 'react';
import { Plus, X, ChevronDown, ChevronRight, AlertTriangle, Check, Settings2, GripVertical, ArrowUp, ArrowDown, MoreHorizontal } from 'lucide-react';
import { useProduct } from '@/contexts/ProductContext';
import { fetchAuthJson } from '@/lib/auth';
import { post, card, inp } from '@/lib/ui';

// CADASTRO DE PRODUTOS — sem programador.
// O produto é reconhecido pelos IDENTIFICADORES: o código do checkout (o UUID que
// aparece no link de pagamento), os domínios das páginas de venda, ou um trecho
// do nome. O mesmo identificador nunca pode estar em dois produtos — um roubaria
// as vendas do outro em silêncio — e a tela barra antes de gravar.
// Ao salvar, o rastreamento passa a usar a lista nova em até 1 minuto.
//
// FUNIL = UM PAINEL: cada produto principal (front) é um cartão; abrindo, o painel único mostra uma LINHA por etapa (principal,
// order bump, upsell, downsell) com o código do checkout dela. Páginas (domínios) e ajustes (etapa, funil, desativar, excluir)
// ficam escondidos atrás de botões, para a tela não ficar poluída. Ordem dos funis: alça/setas (upfiy_products.position).

type Token = { id: number; token: string; type: 'checkout' | 'regex' | 'domain' | 'text' };
type Prod = { id: string; name: string; key: string; kind: string; active: boolean; position: number; cpa_target: number | null; tokens: Token[] };
type Problema = { token: string; motivo: string };
type Grupo = { head: Prod | null; kids: Prod[] };
type Arrasto = { key: string; tipo: 'funil' | 'item' };

const ETAPAS: [string, string][] = [['front', 'Produto principal'], ['order_bump', 'Order bump'], ['upsell', 'Upsell'], ['downsell', 'Downsell']];
const COR_ETAPA: Record<string, string> = {
  front: 'bg-[#E4E6EB]/10 text-[#E4E6EB]',
  order_bump: 'bg-violet-500/15 text-violet-300',
  upsell: 'bg-sky-500/15 text-sky-300',
  downsell: 'bg-amber-500/15 text-amber-300',
};
const rotuloEtapa = (k: string) => ETAPAS.find(([v]) => v === k)?.[1] || k;
const rotuloCurto = (k: string) => (k === 'front' ? 'Principal' : rotuloEtapa(k));

// Código de checkout = o tipo "checkout" ou algo como PPU38CQGE8K (maiúsculas+números) / um UUID, mesmo que gravado como "texto".
const ehCodigoCheckout = (s: string) => (/^[A-Z0-9]{6,16}$/.test(s) && /\d/.test(s) && /[A-Z]/.test(s)) || /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);
const grupoDoToken = (t: Token): 'checkout' | 'domain' | 'text' => (t.type === 'domain' ? 'domain' : t.type === 'checkout' || ehCodigoCheckout(t.token) ? 'checkout' : 'text');
const separar = (txt: string) => txt.split(/[\n,;\s]+/).map((t) => t.trim()).filter(Boolean);

/** Produtos ativos → funis: um front abre um grupo; o que vem depois e não é front entra nele. */
function montarArvore(ativos: Prod[]): Grupo[] {
  const grupos: Grupo[] = [];
  let atual: Grupo | null = null;
  for (const p of [...ativos].sort((a, b) => a.position - b.position)) {
    if (p.kind === 'front') { atual = { head: p, kids: [] }; grupos.push(atual); }
    else {
      if (!atual) { atual = { head: null, kids: [] }; grupos.push(atual); }
      atual.kids.push(p);
    }
  }
  return grupos;
}
const copiar = (g: Grupo[]): Grupo[] => g.map((x) => ({ head: x.head, kids: [...x.kids] }));

export function GerenciarProdutos({ abrirNovo = false }: { abrirNovo?: boolean }) {
  const { refetchProducts } = useProduct();
  const [aberto, setAberto] = useState(abrirNovo);
  const [lista, setLista] = useState<Prod[] | null>(null);
  const [expandido, setExpandido] = useState<string | null>(null); // chave do FUNIL aberto
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const [alvoMsg, setAlvoMsg] = useState<string | null>(null); // em que linha mostrar o resultado (perto do botão que a pessoa apertou)
  const [problemas, setProblemas] = useState<Problema[]>([]);
  const [ocupado, setOcupado] = useState(false);
  const [arrasto, setArrasto] = useState<Arrasto | null>(null);
  const [sobre, setSobre] = useState<string | null>(null);
  const [verInativos, setVerInativos] = useState(false);

  // novo produto (funil novo)
  const [novo, setNovo] = useState(abrirNovo);
  const [nome, setNome] = useState('');
  const [etapa, setEtapa] = useState('front');
  const [idsNovo, setIdsNovo] = useState('');
  // identificadores a adicionar, um campo por produto
  const [idsMaisPor, setIdsMaisPor] = useState<Record<string, string>>({});
  const [paginasAbertas, setPaginasAbertas] = useState<Record<string, boolean>>({});
  const [maisAberto, setMaisAberto] = useState<Record<string, boolean>>({});
  // "+ etapa" dentro de um funil: bump, upsell ou downsell novo
  const [novaEtapa, setNovaEtapa] = useState<{ funil: string; nome: string; kind: string; ids: string } | null>(null);

  const load = useCallback(() => {
    fetchAuthJson<{ products: Prod[] }>('/api/products?all=1').then((d) => setLista(d.products)).catch((e) => setMsg({ ok: false, t: String(e?.message || e) }));
  }, []);
  useEffect(() => { if (aberto && !lista) load(); }, [aberto, lista, load]);

  const chamar = async (body: object) => {
    setOcupado(true); setMsg(null); setProblemas([]);
    const res = await post('/api/products', body);
    const j = await res.json().catch(() => ({}));
    setOcupado(false);
    if (j.problemas?.length) setProblemas(j.problemas);
    return { ok: res.ok, j };
  };

  const criar = async () => {
    setAlvoMsg(null);
    const { ok, j } = await chamar({ action: 'create', name: nome.trim(), kind: etapa, tokens: separar(idsNovo) });
    if (!ok) { setMsg({ ok: false, t: j.error || 'Não consegui criar o produto.' }); return; }
    setMsg({ ok: true, t: `Produto "${nome.trim()}" criado. O rastreamento passa a reconhecê-lo em até 1 minuto.` });
    setNome(''); setIdsNovo(''); setNovo(false); load(); refetchProducts();
  };
  const adicionar = async (p: Prod) => {
    setAlvoMsg(p.key);
    const { ok, j } = await chamar({ action: 'add_tokens', product: p.key, tokens: separar(idsMaisPor[p.key] || '') });
    if (!ok) { setMsg({ ok: false, t: j.error || 'Não consegui adicionar.' }); return; }
    const n = (j.adicionados || []).length;
    const rep: string[] = j.repetidos || [];
    const motivo = rep.length ? `Já estava cadastrado: ${rep.join(', ')}.` : j.problemas?.length ? 'Recusado — veja o motivo abaixo.' : 'Nada reconhecido no que foi colado.';
    setMsg({ ok: n > 0, t: n > 0 ? `Adicionado: ${(j.adicionados || []).join(', ')}.${j.problemas?.length ? ' Alguns foram recusados — veja abaixo.' : ''}` : `Nenhum identificador novo. ${motivo}` });
    if (n > 0) { setIdsMaisPor((v) => ({ ...v, [p.key]: '' })); load(); }
  };
  // Confirmação inline (sem window.confirm: o navegador bloqueia o diálogo depois de alguns "cancelar" e o X parece morto).
  const [removendo, setRemovendo] = useState<number | null>(null);
  const remover = async (p: Prod, t: Token) => {
    if (removendo !== t.id) { setRemovendo(t.id); return; }
    setRemovendo(null); setAlvoMsg(p.key);
    const { ok, j } = await chamar({ action: 'remove_token', product: p.key, token_id: t.id });
    if (!ok) { setMsg({ ok: false, t: j.error || 'Não consegui remover.' }); return; }
    setMsg({ ok: true, t: `"${t.token}" removido.` });
    load();
  };
  const [confirmandoAcao, setConfirmandoAcao] = useState<string | null>(null);
  const atualizar = async (p: Prod, patch: object, confirmar?: string) => {
    setAlvoMsg(p.key);
    if (confirmar) {
      const chave = p.key + JSON.stringify(patch);
      if (confirmandoAcao !== chave) { setConfirmandoAcao(chave); setMsg({ ok: true, t: `${confirmar} Clique de novo para confirmar.` }); return; }
      setConfirmandoAcao(null);
    }
    const { ok, j } = await chamar({ action: 'update', product: p.key, ...patch });
    if (!ok) { setMsg({ ok: false, t: j.error || 'Não consegui alterar.' }); return; }
    load(); refetchProducts();
  };

  // Excluir: tira o produto (e os identificadores dele) de circulação; as vendas e os eventos ficam no histórico.
  const [excluindo, setExcluindo] = useState<string | null>(null);
  const excluir = async (p: Prod) => {
    if (excluindo !== p.key) { setExcluindo(p.key); return; }
    setExcluindo(null); setAlvoMsg(null);
    const { ok, j } = await chamar({ action: 'delete', product: p.key });
    if (!ok) { setMsg({ ok: false, t: j.error || 'Não consegui excluir.' }); return; }
    if (p.kind === 'front') setExpandido(null);
    setMsg({ ok: true, t: `"${p.name}" excluído.${j.vendasMantidas ? ` As ${j.vendasMantidas} venda(s) dele continuam no histórico.` : ''} O rastreamento deixa de reconhecê-lo em até 1 minuto.` });
    load(); refetchProducts();
  };

  // ── árvore e ordem
  const ativos = (lista || []).filter((p) => p.active);
  const inativos = (lista || []).filter((p) => !p.active);
  const arvore = montarArvore(ativos);

  const salvarOrdem = async (grupos: Grupo[]) => {
    const ordem = [...grupos.flatMap((g) => [...(g.head ? [g.head] : []), ...g.kids]), ...[...inativos].sort((a, b) => a.position - b.position)].map((p) => p.key);
    // mostra já; se der erro, recarrega o que está gravado
    setLista((atual) => atual && ordem.map((k, i) => ({ ...atual.find((p) => p.key === k)!, position: i })));
    const { ok, j } = await chamar({ action: 'reorder', order: ordem });
    if (!ok) { setMsg({ ok: false, t: j.error || 'Não consegui salvar a ordem.' }); load(); return; }
    setMsg({ ok: true, t: 'Ordem salva. O rastreamento usa a lista nova em até 1 minuto.' });
    refetchProducts();
  };
  const moverItem = (key: string, funilKey: string | null, antesKey: string | null) => {
    const g = copiar(arvore);
    let item: Prod | undefined;
    for (const x of g) { const i = x.kids.findIndex((k) => k.key === key); if (i >= 0) { item = x.kids.splice(i, 1)[0]; break; } }
    if (!item) return;
    let alvo = g.find((x) => (x.head?.key ?? null) === funilKey);
    if (!alvo) { alvo = { head: null, kids: [] }; g.unshift(alvo); }
    const pos = antesKey ? alvo.kids.findIndex((k) => k.key === antesKey) : -1;
    if (pos >= 0) alvo.kids.splice(pos, 0, item); else alvo.kids.push(item);
    salvarOrdem(g.filter((x) => x.head || x.kids.length));
  };
  const moverFunil = (key: string, antesKey: string | null) => {
    const g = copiar(arvore);
    const i = g.findIndex((x) => x.head?.key === key);
    if (i < 0) return;
    const [grupo] = g.splice(i, 1);
    const pos = antesKey ? g.findIndex((x) => x.head?.key === antesKey) : -1;
    if (pos >= 0) g.splice(pos, 0, grupo); else g.push(grupo);
    salvarOrdem(g);
  };
  const trocarFunil = (idx: number, dir: -1 | 1) => {
    const g = copiar(arvore);
    const j = idx + dir;
    if (j < 0 || j >= g.length) return;
    [g[idx], g[j]] = [g[j], g[idx]];
    salvarOrdem(g);
  };
  const trocarItem = (gi: number, ki: number, dir: -1 | 1) => {
    const g = copiar(arvore);
    const kids = g[gi].kids;
    const j = ki + dir;
    if (j < 0 || j >= kids.length) return;
    [kids[ki], kids[j]] = [kids[j], kids[ki]];
    salvarOrdem(g);
  };
  const soltar = (alvo: { key: string }) => {
    const a = arrasto;
    setArrasto(null); setSobre(null);
    if (!a || a.key === alvo.key || a.tipo !== 'funil') return;
    moverFunil(a.key, alvo.key);
  };

  // Bump / upsell / downsell novo DENTRO do funil: cria e já coloca logo depois do último item dele.
  const criarEtapa = async (g: Grupo) => {
    const f = novaEtapa;
    if (!f || !g.head) return;
    setAlvoMsg(`nova:${g.head.key}`);
    const nomeLimpo = f.nome.trim();
    const { ok, j } = await chamar({ action: 'create', name: nomeLimpo, kind: f.kind, tokens: separar(f.ids) });
    if (!ok) { setMsg({ ok: false, t: j.error || 'Não consegui criar.' }); return; }
    const ordem = arvore.flatMap((x) => [...(x.head ? [x.head] : []), ...x.kids]).map((p) => p.key);
    const ultimo = g.kids.length ? g.kids[g.kids.length - 1].key : g.head.key;
    ordem.splice(ordem.indexOf(ultimo) + 1, 0, nomeLimpo);
    const r = await chamar({ action: 'reorder', order: [...ordem, ...inativos.map((p) => p.key)] });
    setMsg(r.ok ? { ok: true, t: `${rotuloEtapa(f.kind)} "${nomeLimpo}" criado dentro do funil. O rastreamento passa a reconhecê-lo em até 1 minuto.` } : { ok: false, t: r.j.error || 'Criei, mas não consegui posicionar: arraste para o funil certo.' });
    setNovaEtapa(null); load(); refetchProducts();
  };

  const seta = 'p-1 rounded text-zinc-500 hover:text-white hover:bg-white/8 disabled:opacity-25 disabled:hover:bg-transparent cursor-pointer';

  const resultado = (chave: string) => alvoMsg === chave && (
    <>
      {msg && (
        <p className={`text-xs flex items-start gap-1.5 ${msg.ok ? 'text-[#28C76F]' : 'text-red-400'}`}>
          {msg.ok ? <Check className="w-3.5 h-3.5 mt-0.5 shrink-0" /> : <AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0" />}{msg.t}
        </p>
      )}
      {problemas.length > 0 && (
        <div className="rounded-lg border border-amber-500/20 bg-amber-500/5 p-2.5 space-y-1">
          <p className="text-xs text-amber-200">Recusado (o mesmo código não pode estar em dois produtos):</p>
          {problemas.map((x) => <p key={x.token} className="text-xs text-zinc-300"><code className="text-amber-200">{x.token}</code> — {x.motivo}</p>)}
        </div>
      )}
    </>
  );

  const chipToken = (p: Prod, t: Token) => (
    <span key={t.id} className="inline-flex items-center gap-1.5 pl-2 pr-1 py-0.5 rounded-md bg-white/[0.06] text-[11px] text-zinc-200 max-w-full">
      <code className="truncate" title={t.token}>{t.token}</code>
      {removendo === t.id ? (
        <span className="inline-flex items-center gap-1 text-[10px] shrink-0">
          <button type="button" onClick={() => remover(p, t)} disabled={ocupado} className="px-1.5 py-0.5 rounded bg-red-500/80 text-white cursor-pointer">tirar</button>
          <button type="button" onClick={() => setRemovendo(null)} className="text-zinc-400 hover:text-white cursor-pointer">não</button>
        </span>
      ) : (
        <button type="button" onClick={() => remover(p, t)} disabled={ocupado} title="remover" className="text-zinc-500 hover:text-red-400 cursor-pointer shrink-0"><X className="w-3 h-3" /></button>
      )}
    </span>
  );

  /** UMA LINHA por etapa do funil: etiqueta, nome e o(s) código(s) do checkout. O resto fica atrás de "páginas" e "⋯". */
  const linhaEtapa = (p: Prod, o: { funilKey: string | null; pode: { up: boolean; down: boolean } | null; onUp: () => void; onDown: () => void }) => {
    const codigos = p.tokens.filter((t) => grupoDoToken(t) === 'checkout');
    const paginas = p.tokens.filter((t) => grupoDoToken(t) === 'domain');
    const palavras = p.tokens.filter((t) => grupoDoToken(t) === 'text');
    const outros = [...paginas, ...palavras];
    const mais = !!maisAberto[p.key];
    return (
      <div key={p.key} className="py-3 first:pt-1 space-y-2">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
          <span className={`text-[10px] px-1.5 py-0.5 rounded w-[86px] text-center shrink-0 ${COR_ETAPA[p.kind] || COR_ETAPA.front}`}>{rotuloCurto(p.kind)}</span>
          <span className={`text-sm ${p.active ? 'text-zinc-100' : 'text-zinc-500 line-through'} min-w-[140px]`}>{p.name}</span>
          <span className="flex flex-wrap items-center gap-1.5 flex-1 min-w-0">
            {codigos.length === 0 ? <span className="text-[11px] text-zinc-600">sem código de checkout</span> : codigos.map((t) => chipToken(p, t))}
          </span>
          {outros.length > 0 && (
            <button type="button" onClick={() => setPaginasAbertas((v) => ({ ...v, [p.key]: !v[p.key] }))} className="text-[11px] text-zinc-400 hover:text-white cursor-pointer flex items-center gap-1">
              {paginas.length > 0 ? `${paginas.length} página${paginas.length > 1 ? 's' : ''}` : ''}{paginas.length > 0 && palavras.length > 0 ? ' · ' : ''}{palavras.length > 0 ? `${palavras.length} palavra${palavras.length > 1 ? 's' : ''}` : ''}
              {paginasAbertas[p.key] ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />}
            </button>
          )}
          {o.pode && p.active && (
            <span className="flex items-center">
              <button type="button" className={seta} disabled={!o.pode.up || ocupado} onClick={o.onUp} title="Subir"><ArrowUp className="w-3.5 h-3.5" /></button>
              <button type="button" className={seta} disabled={!o.pode.down || ocupado} onClick={o.onDown} title="Descer"><ArrowDown className="w-3.5 h-3.5" /></button>
            </span>
          )}
          <button type="button" onClick={() => setMaisAberto((v) => ({ ...v, [p.key]: !v[p.key] }))} title="Mais opções" className={`${seta} ${mais ? '!text-white bg-white/8' : ''}`}><MoreHorizontal className="w-4 h-4" /></button>
        </div>

        {paginasAbertas[p.key] && outros.length > 0 && (
          <div className="ml-[98px] flex flex-wrap gap-1.5">
            {outros.sort((a, b) => a.token.localeCompare(b.token)).map((t) => chipToken(p, t))}
          </div>
        )}

        <div className="ml-[98px] flex gap-2">
          <input value={idsMaisPor[p.key] || ''} onChange={(e) => setIdsMaisPor((v) => ({ ...v, [p.key]: e.target.value }))}
            onKeyDown={(e) => { if (e.key === 'Enter' && (idsMaisPor[p.key] || '').trim() && !ocupado) adicionar(p); }}
            placeholder="+ colar link do checkout, código ou domínio" className={`${inp} flex-1 !py-1.5 font-mono text-xs`} />
          <button onClick={() => adicionar(p)} disabled={ocupado || !(idsMaisPor[p.key] || '').trim()} className="px-3 py-1.5 rounded-lg bg-white/10 text-zinc-100 text-xs disabled:opacity-40 cursor-pointer">{ocupado && alvoMsg === p.key ? '…' : 'adicionar'}</button>
        </div>
        <div className="ml-[98px] space-y-1.5 empty:hidden">{resultado(p.key)}</div>

        {mais && (
          <div className="ml-[98px] flex flex-wrap items-center gap-3 text-xs rounded-lg bg-black/20 px-3 py-2">
            <label className="text-zinc-400 flex items-center gap-2">etapa
              <select value={p.kind} disabled={ocupado} onChange={(e) => atualizar(p, { kind: e.target.value }, `Mudar "${p.name}" para ${rotuloEtapa(e.target.value)}?\n\nIsso muda como as PRÓXIMAS vendas dele são classificadas (venda nova × bump × upsell).`)} className={`${inp} !py-1`}>
                {ETAPAS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </select>
            </label>
            {p.active && p.kind !== 'front' && (
              <label className="text-zinc-400 flex items-center gap-2">funil
                <select value={o.funilKey ?? ''} disabled={ocupado} onChange={(e) => moverItem(p.key, e.target.value || null, null)} className={`${inp} !py-1`}>
                  {o.funilKey === null && <option value="">— sem funil —</option>}
                  {arvore.filter((g) => g.head).map((g) => <option key={g.head!.key} value={g.head!.key}>{g.head!.name}</option>)}
                </select>
              </label>
            )}
            <button onClick={() => atualizar(p, { active: !p.active }, p.active ? `Desativar "${p.name}"?\n\nAs próximas vendas e visitas dele deixam de ser reconhecidas. As vendas antigas continuam no painel.` : undefined)} disabled={ocupado}
              className={`px-2.5 py-1 rounded-md cursor-pointer ${p.active ? 'bg-white/5 text-zinc-400 hover:text-red-300' : 'bg-[#28C76F]/10 text-[#28C76F]'}`}>{p.active ? 'desativar' : 'reativar'}</button>
            {excluindo === p.key ? (
              <span className="inline-flex items-center gap-2 rounded-md border border-red-500/30 bg-red-500/[0.06] px-2.5 py-1">
                <span className="text-zinc-300">Excluir de vez? As vendas antigas ficam no histórico.</span>
                <button onClick={() => excluir(p)} disabled={ocupado} className="px-2 py-0.5 rounded bg-red-500/90 text-white font-semibold cursor-pointer">Sim, excluir</button>
                <button onClick={() => setExcluindo(null)} className="text-zinc-400 hover:text-white cursor-pointer">não</button>
              </span>
            ) : (
              <button onClick={() => excluir(p)} disabled={ocupado} className="px-2.5 py-1 rounded-md bg-white/5 text-zinc-500 hover:text-red-400 cursor-pointer">excluir</button>
            )}
          </div>
        )}
      </div>
    );
  };

  /** O cartão do funil: cabeçalho curto; aberto, UM painel com uma linha por etapa. */
  const cartaoFunil = (g: Grupo, gi: number, o: { ordenavel: boolean }) => {
    const chave = g.head?.key ?? 'sem-funil';
    const ab = expandido === chave;
    const emCima = sobre === chave && arrasto && arrasto.key !== chave;
    const n = (k: string) => g.kids.filter((x) => x.kind === k).length;
    const resumoEtapas = [['order_bump', 'bump'], ['upsell', 'upsell'], ['downsell', 'downsell']]
      .map(([k, l]) => (n(k) ? `${n(k)} ${l}${n(k) > 1 ? 's' : ''}` : ''))
      .filter(Boolean);
    const nomeFunil = g.head?.name ?? 'Sem funil';
    const ativoFunil = g.head ? g.head.active : true;
    return (
      <div
        key={chave}
        onDragOver={(e) => { if (arrasto?.tipo === 'funil' && g.head) { e.preventDefault(); setSobre(chave); } }}
        onDragLeave={() => setSobre((s) => (s === chave ? null : s))}
        onDrop={(e) => { e.preventDefault(); if (g.head) soltar({ key: g.head.key }); }}
        className={`rounded-xl border ${emCima ? 'border-[#E4E6EB]/70 bg-[#E4E6EB]/5' : ab ? 'border-white/15' : 'border-white/8'} bg-[#161D31]/60 ${arrasto?.key === chave ? 'opacity-40' : ''}`}
      >
        <div className="flex items-center">
          {o.ordenavel && g.head ? (
            <span
              draggable
              onDragStart={(e) => { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', chave); setArrasto({ key: chave, tipo: 'funil' }); }}
              onDragEnd={() => { setArrasto(null); setSobre(null); }}
              title="Arraste para mudar a ordem dos funis"
              className="pl-2 pr-1 py-3 text-zinc-600 hover:text-zinc-300 cursor-grab active:cursor-grabbing"
            ><GripVertical className="w-4 h-4" /></span>
          ) : <span className="pl-3" />}
          <button onClick={() => { setExpandido(ab ? null : chave); setProblemas([]); setMsg(null); setNovaEtapa(null); }} className="flex-1 min-w-0 flex flex-wrap items-center gap-2 pr-2 py-3 text-left cursor-pointer">
            {ab ? <ChevronDown className="w-3.5 h-3.5 text-zinc-500" /> : <ChevronRight className="w-3.5 h-3.5 text-zinc-500" />}
            <span className={`text-sm font-semibold ${ativoFunil ? 'text-zinc-100' : 'text-zinc-500 line-through'}`}>{nomeFunil}</span>
            {!ativoFunil && <span className="text-[10px] px-1.5 py-0.5 rounded bg-red-500/10 text-red-300">desativado</span>}
            {resumoEtapas.length > 0 && <span className="text-[11px] text-zinc-500">{resumoEtapas.join(' · ')}</span>}
          </button>
          {o.ordenavel && g.head && (
            <span className="flex items-center pr-2 shrink-0">
              <button type="button" className={seta} disabled={gi === 0 || ocupado} onClick={() => trocarFunil(gi, -1)} title="Subir"><ArrowUp className="w-3.5 h-3.5" /></button>
              <button type="button" className={seta} disabled={gi === arvore.length - 1 || ocupado} onClick={() => trocarFunil(gi, 1)} title="Descer"><ArrowDown className="w-3.5 h-3.5" /></button>
            </span>
          )}
        </div>

        {ab && (
          <div className="px-4 pb-3 border-t border-white/6">
            {!g.head && <p className="text-[11px] text-amber-300/80 pt-3">Estes itens estão sem funil — abra “⋯” de cada um e escolha o funil.</p>}
            <div className="divide-y divide-white/6">
              {g.head && linhaEtapa(g.head, { funilKey: g.head.key, pode: null, onUp: () => {}, onDown: () => {} })}
              {g.kids.map((k, ki) => linhaEtapa(k, {
                funilKey: g.head?.key ?? null,
                pode: { up: ki > 0, down: ki < g.kids.length - 1 },
                onUp: () => trocarItem(gi, ki, -1), onDown: () => trocarItem(gi, ki, 1),
              }))}
            </div>

            {g.head && g.head.active && (
              <div className="pt-3 border-t border-white/6 space-y-2">
                {novaEtapa?.funil !== chave ? (
                  <div className="flex flex-wrap items-center gap-2">
                    {([['order_bump', 'Order bump'], ['upsell', 'Upsell'], ['downsell', 'Downsell']] as const).map(([k, l]) => (
                      <button key={k} onClick={() => { setNovaEtapa({ funil: chave, nome: '', kind: k, ids: '' }); setAlvoMsg(null); setMsg(null); setProblemas([]); }}
                        className="text-xs px-2.5 py-1 rounded-md border border-white/10 text-zinc-400 hover:text-white hover:bg-white/5 cursor-pointer flex items-center gap-1"><Plus className="w-3 h-3" /> {l}</button>
                    ))}
                  </div>
                ) : (
                  <div className="rounded-lg border border-[#E4E6EB]/25 bg-[#E4E6EB]/5 p-3 space-y-2">
                    <p className="text-xs text-zinc-300">Novo <b>{rotuloEtapa(novaEtapa.kind)}</b> em {nomeFunil}</p>
                    <div className="grid gap-2 sm:grid-cols-[1fr_160px]">
                      <input value={novaEtapa.nome} onChange={(e) => setNovaEtapa({ ...novaEtapa, nome: e.target.value })} placeholder="Nome (igual ao da plataforma de pagamento)" className={`${inp} text-xs`} />
                      <select value={novaEtapa.kind} onChange={(e) => setNovaEtapa({ ...novaEtapa, kind: e.target.value })} className={`${inp} text-xs`}>
                        {ETAPAS.filter(([v]) => v !== 'front').map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                      </select>
                    </div>
                    <input value={novaEtapa.ids} onChange={(e) => setNovaEtapa({ ...novaEtapa, ids: e.target.value })} placeholder="link do checkout ou código" className={`${inp} w-full font-mono text-xs`} />
                    <p className="text-[11px] text-zinc-500">O nome não pode conter o nome de outro produto, e depois de criado não muda.</p>
                    <div className="flex gap-2">
                      <button onClick={() => criarEtapa(g)} disabled={ocupado || novaEtapa.nome.trim().length < 3} className="px-3 py-1.5 rounded-lg bg-[#005AE3] text-white text-xs font-semibold disabled:opacity-40 cursor-pointer">{ocupado ? 'criando…' : 'Criar'}</button>
                      <button onClick={() => setNovaEtapa(null)} className="px-3 py-1.5 rounded-lg text-xs text-zinc-400 hover:text-white cursor-pointer">cancelar</button>
                    </div>
                    {resultado(`nova:${chave}`)}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className={`${card} space-y-3`}>
      <button onClick={() => setAberto(!aberto)} className="w-full flex items-center gap-2 text-left cursor-pointer">
        <Settings2 className="w-4 h-4 text-[#E4E6EB]" />
        <span className="text-sm font-semibold text-zinc-100">Cadastrar e gerenciar produtos</span>
        <span className="text-xs text-zinc-500 hidden sm:inline">— um cartão por funil</span>
        <ChevronDown className={`w-4 h-4 text-zinc-500 ml-auto transition-transform ${aberto ? 'rotate-180' : ''}`} />
      </button>

      {aberto && (
        <>
          <p className="text-xs text-zinc-500 leading-relaxed">
            Abra um funil para ver o produto principal, o order bump e o upsell dele, cada um com o código do checkout. O mesmo código não pode estar em dois produtos.
          </p>

          {alvoMsg === null && msg && <p className={`text-xs flex items-start gap-1.5 ${msg.ok ? 'text-[#28C76F]' : 'text-red-400'}`}>{msg.ok ? <Check className="w-3.5 h-3.5 mt-0.5 shrink-0" /> : <AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0" />}{msg.t}</p>}
          {alvoMsg === null && problemas.length > 0 && (
            <div className="rounded-lg border border-amber-500/20 bg-amber-500/5 p-3 space-y-1">
              <p className="text-xs text-amber-200">Identificadores recusados:</p>
              {problemas.map((p) => <p key={p.token} className="text-xs text-zinc-300"><code className="text-amber-200">{p.token}</code> — {p.motivo}</p>)}
            </div>
          )}

          {!novo ? (
            <button onClick={() => { setNovo(true); setAlvoMsg(null); }} className="px-3 py-2 rounded-lg bg-[#005AE3] text-white text-xs font-semibold cursor-pointer flex items-center gap-1"><Plus className="w-3.5 h-3.5" /> Novo funil</button>
          ) : (
            <div className="rounded-xl border border-[#E4E6EB]/25 bg-[#E4E6EB]/5 p-4 space-y-3">
              <div className="grid gap-3 sm:grid-cols-[1fr_200px]">
                <label className="text-xs text-zinc-400 space-y-1 block">Nome do produto — igual ao da plataforma de pagamento
                  <input value={nome} onChange={(e) => setNome(e.target.value)} placeholder="ex.: Manuscrito dos Milagres" className={`${inp} w-full`} />
                </label>
                <label className="text-xs text-zinc-400 space-y-1 block">Etapa
                  <select value={etapa} onChange={(e) => setEtapa(e.target.value)} className={`${inp} w-full`}>{ETAPAS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
                </label>
              </div>
              <label className="text-xs text-zinc-400 space-y-1 block">Link do checkout e domínios das páginas, um por linha
                <textarea value={idsNovo} onChange={(e) => setIdsNovo(e.target.value)} rows={3} placeholder={'https://pay.exemplo.com/CODIGO\nminhapagina.lovable.app'} className={`${inp} w-full font-mono text-xs`} />
              </label>
              <p className="text-[11px] text-zinc-500">O nome também vale como identificador e depois de criado não muda. Para um bump ou upsell, use o botão “+ Order bump / + Upsell” dentro do funil: ele já coloca no lugar certo.</p>
              <div className="flex gap-2">
                <button onClick={criar} disabled={ocupado || nome.trim().length < 3} className="px-3 py-2 rounded-lg bg-[#005AE3] text-white text-xs font-semibold disabled:opacity-40 cursor-pointer">Criar</button>
                <button onClick={() => { setNovo(false); setProblemas([]); }} className="px-3 py-2 rounded-lg text-xs text-zinc-400 hover:text-white cursor-pointer">cancelar</button>
              </div>
            </div>
          )}

          {!lista ? <p className="text-xs text-zinc-500">Carregando produtos…</p> : (
            <div className="space-y-2">
              {arvore.map((g, gi) => cartaoFunil(g, gi, { ordenavel: true }))}
              {inativos.length > 0 && (
                <div className="space-y-1.5 pt-1">
                  <button onClick={() => setVerInativos(!verInativos)} className="text-xs text-zinc-500 hover:text-zinc-300 flex items-center gap-1 cursor-pointer">
                    {verInativos ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />} Desativados ({inativos.length}) — não aparecem nos dashboards
                  </button>
                  {verInativos && inativos.map((p, i) => cartaoFunil({ head: p, kids: [] }, i, { ordenavel: false }))}
                </div>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}
