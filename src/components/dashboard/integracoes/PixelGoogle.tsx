'use client';

import { useCallback, useEffect, useState } from 'react';
import { MoreVertical, Plus, X } from 'lucide-react';
import { fetchAuthJson } from '@/lib/auth';
import { inp, post } from '@/lib/ui';
import { itemLista, btnAzul } from './Abas';
import { CartoesPixels, FormPixel, type Pixel } from './PixelOutros';

// "Adicionar Pixel" no formato da UTMify (07/11/2026). Tipo Google: escolhe, em cada conta Google do produto, a ação
// de conversão que recebe as compras (google_ads_accounts.conversion_action_id, a mesma que o Worker já usa).
// Meta/TikTok/Kwai/Taboola (09/11/2026): formulário em PixelOutros.tsx, gravado em /api/products/pixels.

type Conta = { accountId: number; customerId: string; nome: string; acaoAtual: string | null; erro?: string };
type Acao = { id: string; name: string; primary: boolean; uploadable: boolean };
// Mesma ordem do select da UTMify.
const TIPOS = [
  { id: 'meta', rotulo: 'Meta (Facebook)' },
  { id: 'google', rotulo: 'Google' },
  { id: 'kwai', rotulo: 'Kwai' },
  { id: 'tiktok', rotulo: 'TikTok' },
  { id: 'taboola', rotulo: 'Taboola' },
];
const titulo = 'text-lg font-medium text-[#d0d2d6]';
const rotuloCampo = 'text-[13px] font-medium text-[#d0d2d6]';

export function PixelGoogle({ produto, rotulo }: { produto: string; rotulo: string }) {
  const [contas, setContas] = useState<Conta[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [gaveta, setGaveta] = useState(false);
  const [menu, setMenu] = useState(false);
  const [editar, setEditar] = useState<Pixel | null>(null);
  const [versao, setVersao] = useState(0);
  const [google, setGoogle] = useState(false); // "Editar Dados" do cartão Google abre a gaveta já no tipo Google
  const carregar = useCallback(() => {
    fetchAuthJson<{ contas: Conta[] }>(`/api/products/configurar-google?product_id=${encodeURIComponent(produto)}`)
      .then((r) => setContas(r.contas || [])).catch((e) => setErro(String(e?.message || e)));
  }, [produto]);
  useEffect(() => { carregar(); }, [carregar]);

  const total = contas?.length ?? 0;
  const comAcao = (contas || []).filter((c) => c.acaoAtual);
  return (
    <>
      {erro && <p className="text-xs text-red-400">Contas Google: {erro}</p>}
      {comAcao.length > 0 && (
        <div className={`${itemLista} flex items-start gap-3`}>
          <div className="flex-1 min-w-0 text-sm text-[#b4b7bd] space-y-0.5">
            <p className="font-semibold text-[#d0d2d6]">Google Ads: Compra</p>
            <p className="truncate">ID: {comAcao.map((c) => c.acaoAtual).join(', ')}</p>
            <p>Tipo: Google</p>
            <p>Produto: {rotulo}</p>
            <p className={comAcao.length === total ? 'text-[#28C76F]' : 'text-amber-300'}>
              Status: {comAcao.length} de {total} conta{total > 1 ? 's' : ''} com conversão de compra
            </p>
          </div>
          <div className="relative">
            <button onClick={() => setMenu(!menu)} aria-label="Opções do pixel Google" className="text-zinc-400 hover:text-white cursor-pointer"><MoreVertical className="w-4 h-4" /></button>
            {menu && (
              <div className="absolute right-0 top-6 z-20 bg-[#283046] rounded-md shadow-[0_4px_24px_0_rgba(34,41,47,0.24)] border border-[#3b4253] text-sm min-w-[170px] py-1">
                <button onClick={() => { setMenu(false); setEditar(null); setGoogle(true); setGaveta(true); }} className="block w-full text-left px-4 py-2 hover:bg-white/5 text-[#d0d2d6] cursor-pointer">Editar Dados</button>
              </div>
            )}
          </div>
        </div>
      )}
      <CartoesPixels produto={produto} rotuloProduto={rotulo} versao={versao} onEditar={(p) => { setEditar(p); setGaveta(true); }} />
      <div><button onClick={() => { setEditar(null); setGoogle(false); setGaveta(true); }} className={btnAzul}><Plus className="w-4 h-4" /> Adicionar Pixel</button></div>
      {gaveta && <Gaveta produto={produto} contas={contas} rotulo={rotulo} inicial={editar} tipoInicial={google ? 'google' : 'meta'} onFechar={() => { setGaveta(false); setEditar(null); }} onSalvo={() => { carregar(); setVersao((v) => v + 1); }} />}
    </>
  );
}

function Gaveta({ produto, contas, rotulo, inicial, tipoInicial, onFechar, onSalvo }: { produto: string; contas: Conta[] | null; rotulo: string; inicial: Pixel | null; tipoInicial: string; onFechar: () => void; onSalvo: () => void }) {
  const [tipo, setTipo] = useState<string>(inicial?.tipo || tipoInicial);
  const [acoes, setAcoes] = useState<Record<number, Acao[] | string>>({}); // lista da conta, ou o erro dela
  const [escolha, setEscolha] = useState<Record<number, string>>({});
  const [salvando, setSalvando] = useState(false);
  const [resultado, setResultado] = useState<string[] | null>(null);

  useEffect(() => {
    for (const c of contas || []) {
      fetchAuthJson<{ actions: Acao[] }>(`/api/google-ads/conversion-actions?accountId=${c.accountId}`)
        .then((r) => setAcoes((a) => ({ ...a, [c.accountId]: r.actions.filter((x) => x.uploadable) })))
        .catch((e) => setAcoes((a) => ({ ...a, [c.accountId]: String(e?.message || e) })));
    }
  }, [contas]);

  const mudou = (contas || []).filter((c) => escolha[c.accountId] && escolha[c.accountId] !== c.acaoAtual);
  const salvar = async () => {
    setSalvando(true);
    const msgs: string[] = [];
    for (const c of mudou) {
      const r = await post('/api/google-ads/conversion-actions', { accountId: c.accountId, action: 'select', conversionActionId: escolha[c.accountId] });
      const j = await r.json().catch(() => ({}));
      msgs.push(r.ok ? `${c.nome}: salvo` : `${c.nome}: ${j.error || 'erro ao salvar'}`);
    }
    setResultado(msgs);
    setSalvando(false);
    onSalvo();
  };

  return (
    <>
      <div className="fixed inset-0 bg-black/50 z-40" onClick={onFechar} />
      <aside className="fixed right-0 top-0 h-full w-full max-w-md z-50 bg-[#283046] shadow-2xl flex flex-col">
        <div className="flex items-center px-5 py-4 border-b border-[#3b4253]">
          <h3 className="text-lg font-medium text-[#d0d2d6] flex-1">{inicial ? 'Editar Pixel' : 'Adicionar Pixel'}</h3>
          <button onClick={onFechar} aria-label="Fechar" className="text-zinc-400 hover:text-white cursor-pointer"><X className="w-4 h-4" /></button>
        </div>
        <div className="px-5 pt-4">
          <label className="block space-y-1">
            <span className={rotuloCampo}>Tipo de Pixel</span>
            <select value={tipo} onChange={(e) => setTipo(e.target.value)} disabled={!!inicial} className={`${inp} w-full`}>
              {TIPOS.map((t) => <option key={t.id} value={t.id}>{t.rotulo}</option>)}
            </select>
          </label>
        </div>
        {tipo !== 'google' ? (
          <FormPixel produto={produto} rotuloProduto={rotulo} tipo={tipo as Pixel['tipo']} inicial={inicial} onSalvo={onSalvo} />
        ) : (<>
        <div className="flex-1 overflow-y-auto p-5 space-y-5 text-sm">

          <div className="space-y-3">
            <p className={titulo}>Conversões de Compra</p>
            <p className="text-[#b4b7bd]">Escolha, em cada conta Google deste produto, a ação que recebe as vendas.</p>
            {!contas && <p className="text-xs text-zinc-400">Lendo as contas…</p>}
            {contas?.length === 0 && <p className="text-amber-300">Nenhuma conta Google ligada a este produto. Ligue uma na aba Anúncios.</p>}
            {contas?.map((c) => {
              const l = acoes[c.accountId];
              return (
                <label key={c.accountId} className="block space-y-1">
                  <span className={rotuloCampo}>{c.nome} <span className="text-[#676d7d] font-mono text-[11px]">{c.customerId}</span></span>
                  {typeof l === 'string' ? <p className="text-red-400 text-xs">{l}</p>
                    : !l ? <p className="text-xs text-zinc-400">Carregando ações…</p>
                    : l.length === 0 ? <p className="text-amber-300 text-xs">Sem ação do tipo &quot;Importar cliques&quot; nesta conta. Crie em Conversões no Google.</p>
                    : (
                      <select value={escolha[c.accountId] ?? c.acaoAtual ?? ''} onChange={(e) => setEscolha({ ...escolha, [c.accountId]: e.target.value })} className={`${inp} w-full`}>
                        {!c.acaoAtual && <option value="" disabled>Selecione…</option>}
                        {l.map((a) => <option key={a.id} value={a.id}>{a.name}{a.primary ? ' (principal)' : ' (secundária)'}</option>)}
                      </select>
                    )}
                </label>
              );
            })}
            <p className="text-[11px] text-[#676d7d]">A ação vale para a conta inteira: se a conta roda outro produto, ele usa a mesma.</p>
          </div>

          <div className="border-t border-[#3b4253] pt-4 space-y-1">
            <p className={titulo}>Conversões de Initiate Checkout (Beta)</p>
            <p className="text-[#b4b7bd]">Em breve. Hoje só a compra vai para o Google.</p>
          </div>

          <div className="border-t border-[#3b4253] pt-4 space-y-2">
            <p className={titulo}>Regra de Purchase</p>
            <div className="space-y-1"><p className={rotuloCampo}>Configuração de envio</p><p className={`${inp} w-full`}>Apenas vendas aprovadas</p></div>
            <div className="space-y-1"><p className={rotuloCampo}>Valor do Envio</p><p className={`${inp} w-full`}>Valor da venda</p></div>
            <div className="space-y-1"><p className={rotuloCampo}>Produto</p><p className={`${inp} w-full`}>{rotulo}</p></div>
            <p className="text-[11px] text-[#676d7d]">É o que o rastreio faz hoje. Trocar estas regras vem no próximo passo.</p>
          </div>
          {resultado && <ul className="text-xs space-y-0.5">{resultado.map((m) => <li key={m} className={m.endsWith('salvo') ? 'text-[#28C76F]' : 'text-red-400'}>{m}</li>)}</ul>}
        </div>
        <div className="p-5 border-t border-[#3b4253]">
          <button onClick={salvar} disabled={salvando || mudou.length === 0} className={`${btnAzul} w-full`}>{salvando ? 'Salvando…' : 'Salvar Dados'}</button>
        </div>
        </>)}
      </aside>
    </>
  );
}
