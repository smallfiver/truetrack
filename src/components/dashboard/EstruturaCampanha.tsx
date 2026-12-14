'use client';

import { useState } from 'react';
import { Copy, Trash2, Plus, X, RotateCcw, Search } from 'lucide-react';
import { caixaInput } from './BarraFiltros';
import { PAISES, IDIOMAS, ATALHOS_LOCAL, BRASIL, nomePais, nomeIdioma, type ItemLocal } from '@/lib/locais-google';

// Peças da tela de duplicar/testar campanha: página de destino, local e idioma, criativos do teste e grupos de anúncios.
// Cada uma cuida de um assunto só, em linhas (uma por criativo/anúncio), em vez de um campo de texto corrido.

/** Aceita ID puro, youtu.be/ID, youtube.com/watch?v=ID, /shorts/ID. */
export function idYoutube(s: string): string | null {
  const t = s.trim();
  const m = t.match(/(?:v=|youtu\.be\/|shorts\/|embed\/)([A-Za-z0-9_-]{11})/) || t.match(/^([A-Za-z0-9_-]{11})$/);
  return m ? m[1] : null;
}
let seq = 0;
export const novaChave = () => `k${++seq}`;

export type Criativo = { chave: string; link: string; nome: string };
/** de = posição do anúncio na campanha original (null = anúncio novo); videoOrig = o vídeo que ele tinha. */
export type AnuncioEd = Criativo & { de: number | null; videoOrig: string; nomeOrig: string };
/** de = posição do grupo na campanha original; copia = grupo a mais (cópia de um que existe). */
export type GrupoEd = { chave: string; de: number; nome: string; copia: boolean; anuncios: AnuncioEd[] };
export type EstruturaOrig = { de: number; nome: string; status: string; anuncios: { de: number; nome: string; status: string; videoId: string; nVideos: number }[] }[];

export const gruposDaOriginal = (e: EstruturaOrig): GrupoEd[] => e.map((g) => ({
  chave: novaChave(), de: g.de, nome: g.nome, copia: false,
  anuncios: g.anuncios.map((a) => ({ chave: novaChave(), de: a.de, link: a.videoId ? 'https://youtu.be/' + a.videoId : '', nome: a.nome, videoOrig: a.videoId, nomeOrig: a.nome })),
}));

/** "link | nome" (um por linha) → criativos. Sem nome, fica vazio (a tela sugere V1, V2…). */
export function lerLinhas(texto: string): Criativo[] {
  return texto.split('\n').map((l) => l.trim()).filter(Boolean).map((l) => {
    const [lk, nome] = l.split(/\s*[|;]\s*/);
    return { chave: novaChave(), link: (lk || '').trim(), nome: (nome || '').trim() };
  });
}

const botaoIcone = 'p-1.5 rounded-md text-zinc-400 hover:text-white hover:bg-white/10 cursor-pointer disabled:opacity-30 disabled:cursor-default';
const chip = 'px-1.5 py-0.5 rounded text-[10px] whitespace-nowrap';

function Miniatura({ id }: { id: string | null }) {
  return id
    // eslint-disable-next-line @next/next/no-img-element
    ? <img src={`https://i.ytimg.com/vi/${id}/mqdefault.jpg`} alt="" loading="lazy" className="w-16 h-9 rounded object-cover bg-black shrink-0" />
    : <span className="w-16 h-9 rounded bg-white/5 border border-dashed border-white/15 shrink-0 flex items-center justify-center text-[9px] text-zinc-500">sem vídeo</span>;
}

/** Uma linha de criativo: miniatura do vídeo, nome, link e o estado (válido, repetido, trocado…). */
function LinhaCriativo({ n, link, nome, sugestao, selo, onLink, onNome, onTirar, onVoltar, podeTirar = true }: {
  n: number; link: string; nome: string; sugestao: string; selo?: { texto: string; tom: 'ok' | 'aviso' | 'erro' | 'neutro' };
  onLink: (v: string) => void; onNome: (v: string) => void; onTirar: () => void; onVoltar?: () => void; podeTirar?: boolean;
}) {
  const id = idYoutube(link);
  const tom = { ok: 'bg-emerald-500/15 text-emerald-300', aviso: 'bg-amber-500/15 text-amber-300', erro: 'bg-red-500/15 text-red-300', neutro: 'bg-white/5 text-zinc-500' };
  const estado = !link.trim() ? { texto: 'cole o link', tom: 'erro' as const } : !id ? { texto: 'link inválido', tom: 'erro' as const } : selo;
  return (
    <div className="flex items-center gap-2 px-2.5 py-2">
      <span className="w-4 text-right text-[11px] text-zinc-500 tabular-nums shrink-0">{n}</span>
      <Miniatura id={id} />
      <div className="flex-1 min-w-0 space-y-1">
        <div className="flex items-center gap-1.5">
          <input value={nome} onChange={(e) => onNome(e.target.value)} placeholder={sugestao} aria-label={`Nome do criativo ${n}`} maxLength={60} className="flex-1 min-w-0 h-7 px-2 rounded-md bg-[#283046] border border-white/10 text-xs text-zinc-100 focus:outline-none focus:border-[#E4E6EB]/50" />
          {estado && <span className={`${chip} ${tom[estado.tom]}`}>{estado.texto}</span>}
        </div>
        <input value={link} onChange={(e) => onLink(e.target.value)} placeholder="https://youtu.be/…" spellCheck={false} aria-label={`Link do YouTube do criativo ${n}`} className="w-full h-7 px-2 rounded-md bg-[#283046] border border-white/10 text-[11px] font-mono text-zinc-300 focus:outline-none focus:border-[#E4E6EB]/50" />
      </div>
      <div className="flex flex-col shrink-0">
        {onVoltar && <button type="button" onClick={onVoltar} title="Voltar ao vídeo original" aria-label="Voltar ao vídeo original" className={botaoIcone}><RotateCcw className="w-3.5 h-3.5" /></button>}
        <button type="button" onClick={onTirar} disabled={!podeTirar} title="Tirar" aria-label={`Tirar o criativo ${n}`} className={botaoIcone}><Trash2 className="w-3.5 h-3.5" /></button>
      </div>
    </div>
  );
}

/** Caixa para colar vários links de uma vez (um por linha, opcional "| nome"). */
function ColarLinks({ rotulo, onAdicionar }: { rotulo: string; onAdicionar: (c: Criativo[]) => void }) {
  const [aberto, setAberto] = useState(false);
  const [texto, setTexto] = useState('');
  const n = texto.split('\n').filter((l) => l.trim()).length;
  if (!aberto) return <button type="button" onClick={() => setAberto(true)} className="flex items-center gap-1.5 text-[11px] text-[#E4E6EB] hover:underline cursor-pointer"><Plus className="w-3.5 h-3.5" /> {rotulo}</button>;
  return (
    <div className="space-y-1.5 rounded-lg border border-white/10 bg-[#161D31] p-2">
      <textarea value={texto} onChange={(e) => setTexto(e.target.value)} rows={3} autoFocus spellCheck={false} placeholder={'https://youtu.be/AbCdEfGhIjK | AD59\nhttps://youtu.be/XyZaBcDeFgH | AD60'} aria-label="Links do YouTube, um por linha" className="w-full px-2 py-1.5 rounded-md bg-[#283046] border border-white/10 text-[11px] font-mono text-zinc-200 focus:outline-none focus:border-[#E4E6EB]/50" />
      <div className="flex items-center gap-2">
        <span className="text-[10px] text-zinc-500 flex-1">Um link por linha. Para dar nome: <span className="font-mono">link | AD59</span></span>
        <button type="button" onClick={() => { setAberto(false); setTexto(''); }} className="text-[11px] text-zinc-400 hover:text-white cursor-pointer">cancelar</button>
        <button type="button" disabled={!n} onClick={() => { onAdicionar(lerLinhas(texto)); setTexto(''); setAberto(false); }} className="px-2.5 py-1 rounded-md bg-[#E4E6EB]/15 text-[11px] font-semibold text-[#E4E6EB] cursor-pointer disabled:opacity-40">Adicionar {n || ''}</button>
      </div>
    </div>
  );
}

/** Criativos repetidos na mesma lista (mesmo vídeo duas vezes). */
const repetidos = (l: { link: string }[]) => { const v = new Map<string, number>(); for (const c of l) { const id = idYoutube(c.link); if (id) v.set(id, (v.get(id) || 0) + 1); } return v; };

// ───────────────────────── PÁGINA DE DESTINO ─────────────────────────
const dominio = (u: string) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return ''; } };
export const urlValida = (u: string) => /^https?:\/\/[^\s]+\.[^\s]+$/i.test(u.trim());

export function CampoDestino({ original, valor, onChange }: { original: string; valor: string; onChange: (v: string) => void }) {
  const [trocar, setTrocar] = useState(!!valor);
  const ok = urlValida(valor);
  return (
    <div className="space-y-2">
      <div className="grid grid-cols-2 gap-2">
        {([[false, 'Manter a da original'], [true, 'Trocar a página']] as const).map(([k, r]) => (
          <button key={r} type="button" aria-pressed={trocar === k} onClick={() => { setTrocar(k); if (!k) onChange(''); }} className={`p-2 rounded-lg border text-left text-[11px] font-semibold cursor-pointer ${trocar === k ? 'border-[#E4E6EB]/50 bg-[#E4E6EB]/5 text-[#E4E6EB]' : 'border-white/10 text-zinc-300 hover:border-white/25'}`}>{r}</button>
        ))}
      </div>
      <div className="rounded-lg border border-white/10 bg-[#161D31] px-2.5 py-2">
        <p className="text-[10px] uppercase tracking-wide text-zinc-500">Hoje na campanha</p>
        <p className="text-xs text-zinc-200 font-semibold truncate">{dominio(original) || '—'}</p>
        <p className="text-[11px] text-zinc-500 font-mono break-all">{original || 'não consegui ler a página da original'}</p>
      </div>
      {trocar && (
        <div className="space-y-1">
          <input value={valor} onChange={(e) => onChange(e.target.value)} placeholder="https://novodominio.com/pagina" spellCheck={false} autoFocus aria-label="Nova página de destino" className={`${caixaInput} w-full font-mono text-xs`} />
          {!valor.trim() ? <p className="text-[11px] text-amber-300">Cole o link novo. Vazio = fica a da original.</p>
            : ok ? <p className="text-[11px] text-emerald-300">✓ Todos os anúncios vão para <b>{dominio(valor)}</b>{dominio(valor) === dominio(original) ? ' (mesmo domínio, página diferente)' : ''}.</p>
            : <p className="text-[11px] text-red-400">Link incompleto: precisa começar com https:// e ter o domínio.</p>}
        </div>
      )}
    </div>
  );
}

// ───────────────────────── LOCAL E IDIOMA ─────────────────────────
export type LocaisEd = { paises: string[]; excluir: string[]; idiomas: string[] };

function Buscador({ rotulo, itens, fora, onEscolher }: { rotulo: string; itens: ItemLocal[]; fora: string[]; onEscolher: (id: string) => void }) {
  const [q, setQ] = useState('');
  const sem = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const achados = q.trim() ? itens.filter((i) => !fora.includes(i.id) && (sem(i.nome).includes(sem(q.trim())) || i.cod.toLowerCase() === q.trim().toLowerCase())).slice(0, 8) : [];
  return (
    <div className="relative">
      <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
      <input value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && achados[0]) { e.preventDefault(); onEscolher(achados[0].id); setQ(''); } }} placeholder={rotulo} aria-label={rotulo} className="w-full h-8 pl-8 pr-2 rounded-md bg-[#283046] border border-white/10 text-xs text-zinc-200 focus:outline-none focus:border-[#E4E6EB]/50" />
      {q.trim() && (
        <div className="absolute z-10 left-0 right-0 mt-1 rounded-md border border-white/15 bg-[#283046] shadow-xl max-h-48 overflow-y-auto">
          {achados.length === 0 ? <p className="px-2.5 py-2 text-[11px] text-zinc-500">Nada encontrado.</p>
            : achados.map((i) => <button key={i.id} type="button" onClick={() => { onEscolher(i.id); setQ(''); }} className="block w-full text-left px-2.5 py-1.5 text-xs text-zinc-200 hover:bg-white/10 cursor-pointer">{i.nome} <span className="text-zinc-500">{i.cod.toUpperCase()}</span></button>)}
        </div>
      )}
    </div>
  );
}
function Chips({ ids, nome, onTirar, tom = 'neutro', vazio }: { ids: string[]; nome: (id: string) => string; onTirar: (id: string) => void; tom?: 'neutro' | 'erro'; vazio: string }) {
  if (!ids.length) return <p className="text-[11px] text-zinc-500">{vazio}</p>;
  return (
    <div className="flex flex-wrap gap-1">
      {ids.map((id) => (
        <span key={id} className={`inline-flex items-center gap-1 pl-2 pr-1 py-0.5 rounded-full text-[11px] ${tom === 'erro' ? 'bg-red-500/15 text-red-200' : 'bg-white/10 text-zinc-100'}`}>
          {nome(id)}
          <button type="button" onClick={() => onTirar(id)} aria-label={`Tirar ${nome(id)}`} className="p-0.5 rounded-full hover:bg-white/15 cursor-pointer"><X className="w-3 h-3" /></button>
        </span>
      ))}
    </div>
  );
}
export const resumoLocais = (l: LocaisEd) => `${l.paises.length ? l.paises.map(nomePais).join(', ') : 'todos os países'}${l.excluir.length ? ` (menos ${l.excluir.map(nomePais).join(', ')})` : ''} · ${l.idiomas.length ? l.idiomas.map(nomeIdioma).join(', ') : 'todos os idiomas'}`;

export function EditorLocais({ original, trocar, onTrocar, valor, onChange }: { original: LocaisEd | null; trocar: boolean; onTrocar: (v: boolean) => void; valor: LocaisEd; onChange: (v: LocaisEd) => void }) {
  const [verExcluir, setVerExcluir] = useState(valor.excluir.length > 0);
  const soBrasil = valor.paises.length === 1 && valor.paises[0] === BRASIL;
  const tira = (campo: keyof LocaisEd, id: string) => onChange({ ...valor, [campo]: valor[campo].filter((x) => x !== id) });
  const poe = (campo: keyof LocaisEd, id: string) => onChange({ ...valor, [campo]: [...valor[campo], id], ...(campo === 'paises' ? { excluir: valor.excluir.filter((x) => x !== id) } : campo === 'excluir' ? { paises: valor.paises.filter((x) => x !== id) } : {}) });
  return (
    <div className="space-y-2.5">
      <div className="grid grid-cols-2 gap-2">
        {([[false, 'Igual à original'], [true, 'Escolher aqui']] as const).map(([k, r]) => (
          <button key={r} type="button" aria-pressed={trocar === k} onClick={() => onTrocar(k)} className={`p-2 rounded-lg border text-left text-[11px] font-semibold cursor-pointer ${trocar === k ? 'border-[#E4E6EB]/50 bg-[#E4E6EB]/5 text-[#E4E6EB]' : 'border-white/10 text-zinc-300 hover:border-white/25'}`}>{r}</button>
        ))}
      </div>
      {!trocar ? (
        <div className="rounded-lg border border-white/10 bg-[#161D31] px-2.5 py-2">
          <p className="text-[10px] uppercase tracking-wide text-zinc-500">Hoje na campanha</p>
          <p className="text-xs text-zinc-200">{original ? resumoLocais(original) : 'lendo…'}</p>
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] text-zinc-500">Atalhos:</span>
            {ATALHOS_LOCAL.map((a) => <button key={a.rotulo} type="button" onClick={() => { onChange({ paises: a.paises, excluir: [], idiomas: a.idiomas }); setVerExcluir(false); }} className="px-2 py-1 rounded-md bg-white/8 text-[11px] text-zinc-200 hover:bg-white/15 cursor-pointer">{a.rotulo}</button>)}
            {original && <button type="button" onClick={() => onChange({ ...original })} className="px-2 py-1 rounded-md text-[11px] text-zinc-400 hover:text-white cursor-pointer">os da original</button>}
          </div>
          <div className="space-y-1.5">
            <p className="text-[11px] font-semibold text-zinc-200">Países <span className="font-normal text-zinc-500">· {valor.paises.length}</span></p>
            <Chips ids={valor.paises} nome={nomePais} onTirar={(id) => tira('paises', id)} vazio="Nenhum país escolhido ainda." />
            <Buscador rotulo="Buscar país para adicionar…" itens={PAISES} fora={valor.paises} onEscolher={(id) => poe('paises', id)} />
          </div>
          {verExcluir ? (
            <div className="space-y-1.5">
              <p className="text-[11px] font-semibold text-zinc-200">Países excluídos <span className="font-normal text-zinc-500">· {valor.excluir.length}</span></p>
              <Chips ids={valor.excluir} nome={nomePais} onTirar={(id) => tira('excluir', id)} tom="erro" vazio="Nenhum país excluído." />
              <Buscador rotulo="Buscar país para excluir…" itens={PAISES} fora={valor.excluir} onEscolher={(id) => poe('excluir', id)} />
            </div>
          ) : <button type="button" onClick={() => setVerExcluir(true)} className="text-[11px] text-zinc-400 hover:text-white cursor-pointer">+ excluir algum país</button>}
          <div className="space-y-1.5">
            <p className="text-[11px] font-semibold text-zinc-200">Idiomas <span className="font-normal text-zinc-500">· {valor.idiomas.length || 'todos'}</span></p>
            <Chips ids={valor.idiomas} nome={nomeIdioma} onTirar={(id) => tira('idiomas', id)} vazio="Sem idioma escolhido = todos os idiomas." />
            <Buscador rotulo="Buscar idioma para adicionar…" itens={IDIOMAS} fora={valor.idiomas} onEscolher={(id) => poe('idiomas', id)} />
          </div>
          {valor.paises.length === 0 ? <p className="text-[11px] text-red-400">Escolha pelo menos um país.</p>
            : <p className="text-[11px] text-zinc-500">{soBrasil ? 'Só Brasil: a campanha fica com Wi-Fi e horário 05:00–00:00 (os da original, se ela tiver).' : 'Destino fora do Brasil (ou mais de um país): vai sem a restrição de Wi-Fi e sem horário.'}</p>}
        </>
      )}
    </div>
  );
}

// ───────────────────────── CRIATIVOS DO TESTE ─────────────────────────
export function EditorCriativos({ valor, onChange }: { valor: Criativo[]; onChange: (v: Criativo[]) => void }) {
  const rep = repetidos(valor);
  const muda = (chave: string, p: Partial<Criativo>) => onChange(valor.map((c) => (c.chave === chave ? { ...c, ...p } : c)));
  return (
    <div className="space-y-2">
      {valor.length === 0 ? (
        <div className="rounded-lg border border-dashed border-white/15 px-3 py-4 text-center">
          <p className="text-xs text-zinc-300">Nenhum criativo ainda.</p>
          <p className="text-[11px] text-zinc-500">Cole os links do YouTube dos vídeos que quer testar.</p>
        </div>
      ) : (
        <div className="rounded-lg border border-white/10 divide-y divide-white/5 max-h-96 overflow-y-auto">
          {valor.map((c, i) => {
            const id = idYoutube(c.link);
            return <LinhaCriativo key={c.chave} n={i + 1} link={c.link} nome={c.nome} sugestao={`V${i + 1}`}
              selo={id && (rep.get(id) || 0) > 1 ? { texto: 'repetido', tom: 'aviso' } : { texto: '✓ ok', tom: 'ok' }}
              onLink={(v) => muda(c.chave, { link: v })} onNome={(v) => muda(c.chave, { nome: v })} onTirar={() => onChange(valor.filter((x) => x.chave !== c.chave))} />;
          })}
        </div>
      )}
      <div className="flex items-center gap-3">
        <ColarLinks rotulo={valor.length ? 'Adicionar mais criativos' : 'Colar os links dos criativos'} onAdicionar={(n) => onChange([...valor, ...n])} />
        {valor.length > 1 && <button type="button" onClick={() => onChange([])} className="ml-auto text-[11px] text-zinc-500 hover:text-zinc-200 cursor-pointer">limpar tudo</button>}
      </div>
    </div>
  );
}

// ───────────────────────── GRUPOS DE ANÚNCIOS ─────────────────────────
/** `teste`: os grupos não mostram anúncios (cada grupo recebe todos os criativos do teste). */
export function EditorGrupos({ valor, onChange, original, teste, nCriativos = 0 }: { valor: GrupoEd[]; onChange: (v: GrupoEd[]) => void; original: EstruturaOrig; teste: boolean; nCriativos?: number }) {
  const muda = (chave: string, p: Partial<GrupoEd>) => onChange(valor.map((g) => (g.chave === chave ? { ...g, ...p } : g)));
  const mudaAd = (g: GrupoEd, chave: string, p: Partial<AnuncioEd>) => muda(g.chave, { anuncios: g.anuncios.map((a) => (a.chave === chave ? { ...a, ...p } : a)) });
  const duplicar = (g: GrupoEd) => {
    const i = valor.indexOf(g);
    const copia: GrupoEd = { ...g, chave: novaChave(), copia: true, nome: `${g.nome} (cópia)`, anuncios: g.anuncios.map((a) => ({ ...a, chave: novaChave() })) };
    onChange([...valor.slice(0, i + 1), copia, ...valor.slice(i + 1)]);
  };
  const tirados = original.filter((o) => !valor.some((g) => g.de === o.de && !g.copia));
  return (
    <div className="space-y-2">
      {valor.map((g, gi) => {
        const rep = repetidos(g.anuncios);
        const nomeRepetido = valor.some((x) => x !== g && x.nome.trim().toLowerCase() === g.nome.trim().toLowerCase());
        const orig = original.find((o) => o.de === g.de);
        const faltam = !g.copia && orig ? orig.anuncios.filter((o) => !g.anuncios.some((a) => a.de === o.de)) : [];
        return (
          <div key={g.chave} className="rounded-lg border border-white/10 bg-[#161D31]">
            <div className="flex items-center gap-2 px-2.5 py-2 border-b border-white/5">
              <span className="text-[10px] text-zinc-500 shrink-0">Grupo {gi + 1}</span>
              <input value={g.nome} onChange={(e) => muda(g.chave, { nome: e.target.value })} aria-label={`Nome do grupo ${gi + 1}`} maxLength={200} className="flex-1 min-w-0 h-7 px-2 rounded-md bg-[#283046] border border-white/10 text-xs font-semibold text-zinc-100 focus:outline-none focus:border-[#E4E6EB]/50" />
              {g.copia && <span className={`${chip} bg-sky-500/15 text-sky-300`}>grupo a mais</span>}
              <button type="button" onClick={() => duplicar(g)} disabled={valor.length >= 20} title="Criar mais um grupo igual a este" aria-label={`Duplicar o grupo ${g.nome}`} className={botaoIcone}><Copy className="w-3.5 h-3.5" /></button>
              <button type="button" onClick={() => onChange(valor.filter((x) => x.chave !== g.chave))} disabled={valor.length <= 1} title={valor.length <= 1 ? 'A campanha precisa de pelo menos um grupo' : 'Tirar este grupo da campanha nova'} aria-label={`Tirar o grupo ${g.nome}`} className={botaoIcone}><Trash2 className="w-3.5 h-3.5" /></button>
            </div>
            {nomeRepetido && <p className="px-2.5 pt-1.5 text-[11px] text-amber-300">Outro grupo tem o mesmo nome: o painel acrescenta um número para o Google aceitar.</p>}
            {teste ? (
              <p className="px-2.5 py-2 text-[11px] text-zinc-400">Mesmo público e segmentação do grupo original · recebe <b className="text-zinc-200">{nCriativos} criativo(s)</b> do teste.</p>
            ) : (
              <>
                {g.anuncios.length === 0 ? <p className="px-2.5 py-2 text-[11px] text-red-400">Grupo sem anúncio: adicione um vídeo ou tire o grupo.</p> : (
                  <div className="divide-y divide-white/5">
                    {g.anuncios.map((a, ai) => {
                      const id = idYoutube(a.link);
                      const novo = a.de == null;
                      const trocado = !novo && id !== a.videoOrig;
                      const selo = id && (rep.get(id) || 0) > 1 ? { texto: 'repetido', tom: 'aviso' as const } : novo ? { texto: 'novo', tom: 'ok' as const } : trocado ? { texto: 'vídeo trocado', tom: 'aviso' as const } : { texto: 'igual', tom: 'neutro' as const };
                      return <LinhaCriativo key={a.chave} n={ai + 1} link={a.link} nome={a.nome} sugestao={`V${ai + 1}`} selo={selo}
                        onLink={(v) => mudaAd(g, a.chave, { link: v })} onNome={(v) => mudaAd(g, a.chave, { nome: v })}
                        onVoltar={trocado ? () => mudaAd(g, a.chave, { link: 'https://youtu.be/' + a.videoOrig, nome: a.nomeOrig }) : undefined}
                        onTirar={() => muda(g.chave, { anuncios: g.anuncios.filter((x) => x.chave !== a.chave) })} />;
                    })}
                  </div>
                )}
                <div className="flex flex-wrap items-center gap-3 px-2.5 py-2 border-t border-white/5">
                  <ColarLinks rotulo="Adicionar anúncio (vídeo)" onAdicionar={(n) => muda(g.chave, { anuncios: [...g.anuncios, ...n.map((c) => ({ ...c, de: null, videoOrig: '', nomeOrig: '' }))] })} />
                  {faltam.length > 0 && <button type="button" onClick={() => muda(g.chave, { anuncios: [...g.anuncios, ...faltam.map((o) => ({ chave: novaChave(), de: o.de, link: o.videoId ? 'https://youtu.be/' + o.videoId : '', nome: o.nome, videoOrig: o.videoId, nomeOrig: o.nome }))] })} className="ml-auto text-[11px] text-zinc-400 hover:text-white cursor-pointer">devolver {faltam.length} anúncio(s) tirado(s)</button>}
                </div>
              </>
            )}
          </div>
        );
      })}
      {tirados.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-zinc-500">
          Grupos tirados:
          {tirados.map((o) => <button key={o.de} type="button" onClick={() => onChange([...valor, ...gruposDaOriginal([o])].sort((a, b) => a.de - b.de))} className="px-2 py-0.5 rounded-md bg-white/8 text-zinc-300 hover:bg-white/15 cursor-pointer">+ {o.nome}</button>)}
        </div>
      )}
      <p className="text-[11px] text-zinc-500">{teste ? 'Duplicar cria mais um grupo com o mesmo público (para diferenciar, ajuste o público depois no Google Ads). Tirar deixa o grupo fora do teste.' : 'Os anúncios novos usam os textos, o logo e a chamada do primeiro anúncio do grupo. Duplicar cria mais um grupo com o mesmo público.'}</p>
    </div>
  );
}

/** O que impede criar (lista vazia = pronto). */
export function problemasDaEstrutura(grupos: GrupoEd[], teste: boolean, criativos: Criativo[]): string[] {
  const p: string[] = [];
  if (!grupos.length) p.push('A campanha precisa de pelo menos um grupo de anúncios.');
  if (teste) {
    if (!criativos.length) p.push('Cole pelo menos um criativo para o teste.');
    else if (criativos.some((c) => !idYoutube(c.link))) p.push('Há criativo com link inválido.');
    if (criativos.length > 20) p.push('No máximo 20 criativos por teste.');
  } else {
    for (const g of grupos) {
      if (!g.anuncios.length) p.push(`O grupo "${g.nome}" está sem anúncio.`);
      else if (g.anuncios.some((a) => !idYoutube(a.link))) p.push(`O grupo "${g.nome}" tem anúncio com link inválido.`);
    }
  }
  return p;
}

/** O pedido de estrutura que vai para o servidor. */
export function estruturaParaPedido(grupos: GrupoEd[], teste: boolean, criativos: Criativo[]) {
  return {
    grupos: grupos.map((g) => ({
      de: g.de, nome: g.nome.trim(),
      anuncios: teste
        ? criativos.map((c, i) => ({ link: c.link.trim(), nome: c.nome.trim() || `V${i + 1}` }))
        : g.anuncios.map((a, i) => ({ ...(a.de != null ? { de: a.de } : {}), link: a.link.trim(), nome: a.nome.trim() || (a.de != null ? a.nomeOrig : `V${i + 1}`) })),
    })),
  };
}
