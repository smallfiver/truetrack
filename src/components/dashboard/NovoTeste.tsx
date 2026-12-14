'use client';

import { useEffect, useState } from 'react';
import { FlaskConical, X } from 'lucide-react';
import { fetchAuthJson } from '@/lib/auth';
import { inp, post } from '@/lib/ui';
import { CaixaFiltro, caixaInput } from './BarraFiltros';

// "Novo teste" — sobe uma campanha de teste em 1 minuto: escolhe o molde (campanha que já roda), cola os
// vídeos novos, orçamento, e o painel cria no Google Ads igual ao molde trocando só os vídeos.
type Molde = { customerId: string; campaignId: string; nome: string; status: string; orcamento: number; conta: string; doProduto: boolean };
type Resumo = { nome: string; orcamentoDia: number; bidding: string; targetCpa: number | null; locais: number; idiomas: number; canais: string[]; publicos: number; temAnuncio: boolean; urlFinal: string | null; videosDoMolde: string[]; textos: { titulos: number; descricoes: number } };

const hoje = () => { const d = new Date(); return `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}.${String(d.getFullYear()).slice(2)}`; };
// "PF500 - TESTE DESFOQUE FAMOSO - 19.9.26" → "PF500"
const prefixo = (nome: string) => (nome.match(/^[A-Z0-9-]+/)?.[0] || nome.split(' ')[0]).trim();

export function NovoTeste({ produto, rotulo, onCriado }: { produto: string; rotulo: string; onCriado?: () => void }) {
  const [aberto, setAberto] = useState(false);
  const [moldes, setMoldes] = useState<Molde[] | null>(null);
  const [molde, setMolde] = useState<string>('');
  const [resumo, setResumo] = useState<Resumo | null>(null);
  const [lendo, setLendo] = useState(false);
  const [sufixo, setSufixo] = useState('TESTE');
  const [videos, setVideos] = useState('');
  const [orcamento, setOrcamento] = useState('');
  const [ativar, setAtivar] = useState(true);
  const [erro, setErro] = useState<string | null>(null);
  const [criando, setCriando] = useState(false);
  const [feito, setFeito] = useState<{ nome: string; anuncios: number; ativar: boolean; avisouGrupo: boolean } | null>(null);

  useEffect(() => {
    if (!aberto) return;
    fetchAuthJson<{ modelos: Molde[] }>(`/api/products/novo-teste?product_id=${encodeURIComponent(produto)}`).then((d) => { setMoldes(d.modelos); if (d.modelos[0] && !molde) setMolde(`${d.modelos[0].customerId}:${d.modelos[0].campaignId}`); }).catch((e) => setErro(String(e?.message || e)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [aberto, produto]);
  useEffect(() => {
    if (!molde) return;
    const [cid, camp] = molde.split(':');
    setLendo(true); setResumo(null); setErro(null);
    fetchAuthJson<{ modelo: Resumo }>(`/api/products/novo-teste?product_id=${encodeURIComponent(produto)}&customer_id=${cid}&campaign_id=${camp}`)
      .then((d) => { setResumo(d.modelo); setOrcamento((o) => o || String(d.modelo.orcamentoDia)); })
      .catch((e) => setErro(String(e?.message || e))).finally(() => setLendo(false));
  }, [molde, produto]);

  const m = moldes?.find((x) => `${x.customerId}:${x.campaignId}` === molde);
  const linhas = videos.split('\n').map((l) => l.trim()).filter(Boolean);
  const lista = linhas.map((l, i) => { const [a, b] = l.split(/\s*[|;]\s*/); return { id: (a || '').trim(), rotulo: (b || '').trim() || `V${i + 1}` }; });
  const nome = m ? `${prefixo(m.nome)} - ${sufixo.trim().toUpperCase() || 'TESTE'} - ${hoje()}` : '';

  const criar = async () => {
    if (!m || !lista.length) return;
    const msg = `Criar no Google Ads, na conta ${m.conta}:\n\n${nome}\n${lista.length} criativo(s) · R$ ${orcamento}/dia · ${ativar ? 'ATIVA na hora' : 'pausada'}\nmolde: ${m.nome}\n\nO grupo do WhatsApp vai ser avisado. Confirmar?`;
    if (!window.confirm(msg)) return;
    setCriando(true); setErro(null);
    const r = await post('/api/products/novo-teste', { product: produto, customer_id: m.customerId, campaign_id: m.campaignId, nome, orcamento, videos: lista, ativar });
    const j = await r.json().catch(() => ({}));
    setCriando(false);
    if (!r.ok) { setErro(j.error || 'Não consegui criar.'); return; }
    setFeito({ nome: j.nome, anuncios: j.anuncios, ativar: j.ativar, avisouGrupo: j.avisouGrupo });
    setVideos(''); onCriado?.();
  };

  return (
    <>
      <button onClick={() => { setAberto(true); setFeito(null); }} className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#005AE3] text-white text-xs font-semibold cursor-pointer"><FlaskConical className="w-3.5 h-3.5" /> Novo teste</button>
      {aberto && (
        <>
          <div className="fixed inset-0 bg-black/50 z-40" onClick={() => setAberto(false)} />
          <aside className="fixed right-0 top-0 h-full w-full max-w-lg z-50 bg-[#161D31] border-l border-white/10 shadow-2xl flex flex-col">
            <div className="flex items-center gap-2 px-5 py-4 border-b border-white/8">
              <h3 className="text-sm font-semibold text-zinc-100 flex-1">Novo teste — {rotulo}</h3>
              <button onClick={() => setAberto(false)} className="text-zinc-400 hover:text-white cursor-pointer"><X className="w-4 h-4" /></button>
            </div>
            <div className="flex-1 overflow-y-auto p-5 space-y-4">
              {feito ? (
                <div className="rounded-lg border border-[#E4E6EB]/30 bg-[#E4E6EB]/5 p-4 space-y-2">
                  <p className="text-sm text-zinc-100">Criada: <b>{feito.nome}</b></p>
                  <p className="text-xs text-zinc-300">{feito.anuncios} criativo(s) · {feito.ativar ? 'ativa — o Google ainda vai aprovar os anúncios (minutos a horas); só gasta depois disso' : 'criada pausada'}.</p>
                  <p className="text-xs text-zinc-400">{feito.avisouGrupo ? 'Grupo do WhatsApp avisado.' : 'Não consegui avisar o grupo (ponte do WhatsApp fora) — a campanha foi criada normalmente.'}</p>
                  <button onClick={() => setFeito(null)} className="text-xs text-[#E4E6EB] cursor-pointer">subir outro teste</button>
                </div>
              ) : (
                <>
                  <p className="text-[11px] text-zinc-500">Copia a campanha-molde (lance, local, idioma, canais, público e textos do anúncio) trocando só os vídeos. Um anúncio por vídeo, pra medir cada criativo separado.</p>
                  <CaixaFiltro rotulo="Campanha-molde (conta)" className="w-full">
                    <select value={molde} onChange={(e) => setMolde(e.target.value)} className={`${caixaInput} w-full cursor-pointer`}>
                      {!moldes && <option>Carregando…</option>}
                      {moldes && moldes.length === 0 && <option value="">Nenhuma campanha Demand Gen ligada a {rotulo}</option>}
                      {moldes?.map((x) => <option key={`${x.customerId}:${x.campaignId}`} value={`${x.customerId}:${x.campaignId}`} className="bg-[#283046]">{x.conta} · {x.nome}{x.doProduto ? '' : ' (conta do produto)'}</option>)}
                    </select>
                  </CaixaFiltro>
                  {lendo && <p className="text-[11px] text-zinc-500">Lendo o molde no Google Ads…</p>}
                  {resumo && (
                    <div className="rounded-lg bg-[#283046] border border-white/8 p-3 text-[11px] text-zinc-400 space-y-0.5">
                      <p><b className="text-zinc-200">Molde:</b> R$ {resumo.orcamentoDia}/dia · {resumo.bidding === 'MAXIMIZE_CONVERSIONS' ? 'maximizar conversões' : resumo.bidding}{resumo.targetCpa ? ` · CPA alvo R$ ${resumo.targetCpa}` : ''}</p>
                      <p>{resumo.locais} local(is) · {resumo.idiomas} idioma(s) · canais: {resumo.canais.join(', ') || 'padrão'} · {resumo.publicos} público(s)</p>
                      <p>Anúncio: {resumo.textos.titulos} títulos, {resumo.textos.descricoes} descrições · URL {resumo.urlFinal}</p>
                      {resumo.videosDoMolde.length > 0 && <p>Vídeos do molde: {resumo.videosDoMolde.join(', ')}</p>}
                      {!resumo.temAnuncio && <p className="text-amber-300">Este molde não tem anúncio de vídeo Demand Gen — escolha outro.</p>}
                    </div>
                  )}
                  <CaixaFiltro rotulo="Vídeos novos — link ou ID do YouTube, um por linha (opcional: | nome do criativo)" className="w-full">
                    <textarea value={videos} onChange={(e) => setVideos(e.target.value)} rows={4} placeholder={'https://youtu.be/AbCdEfGhIjK | AD59\nAbCdEfGhIjK | AD60'} className={`${inp} w-full font-mono text-xs`} />
                  </CaixaFiltro>
                  <div className="grid grid-cols-2 gap-3">
                    <CaixaFiltro rotulo="Sufixo do nome" className="w-full"><input value={sufixo} onChange={(e) => setSufixo(e.target.value)} className={`${caixaInput} w-full`} /></CaixaFiltro>
                    <CaixaFiltro rotulo="Orçamento por dia (R$)" className="w-full"><input value={orcamento} onChange={(e) => setOrcamento(e.target.value)} inputMode="decimal" className={`${caixaInput} w-full`} /></CaixaFiltro>
                  </div>
                  <label className="flex items-center gap-2 text-xs text-zinc-300 cursor-pointer"><input type="checkbox" checked={ativar} onChange={(e) => setAtivar(e.target.checked)} className="accent-[#005AE3]" /> Ativar ao criar (senão nasce pausada)</label>
                  {m && <p className="text-[11px] text-zinc-500">Vai chamar: <code className="text-zinc-300">{nome}</code> · {lista.length} criativo(s){lista.length ? `: ${lista.map((v) => v.rotulo).join(', ')}` : ''}</p>}
                  {erro && <p className="text-xs text-red-400">{erro}</p>}
                </>
              )}
            </div>
            {!feito && (
              <div className="p-5 border-t border-white/8">
                <button onClick={criar} disabled={criando || !m || !resumo?.temAnuncio || !lista.length || !(Number(orcamento.replace(',', '.')) > 0)} className="w-full py-2.5 rounded-lg bg-[#005AE3] text-white text-sm font-semibold cursor-pointer disabled:opacity-40">{criando ? 'Criando no Google Ads…' : `Criar teste${lista.length ? ` (${lista.length} criativo${lista.length > 1 ? 's' : ''})` : ''}`}</button>
              </div>
            )}
          </aside>
        </>
      )}
    </>
  );
}
