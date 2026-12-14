'use client';

import { useCallback, useEffect, useState } from 'react';
import { MoreVertical, X } from 'lucide-react';
import { fetchAuthJson } from '@/lib/auth';
import { inp, post } from '@/lib/ui';
import { itemLista, btnAzul } from './Abas';

// Pixels Meta / TikTok / Kwai / Taboola do produto, no desenho do "Adicionar Pixel" da UTMify (raio-X REA 09/11/2026):
// mesmos campos, textos, ⓘ e cores. Grava em /api/products/pixels (kv_config PRODUCT_PIXELS). O Worker usa os IDs no
// /t.js?k= (pixel no navegador) e o token na API de Conversões / Events API, com o MESMO event_id (deduplica).
// Kwai e Taboola ficam gravados, mas o envio deles ainda não existe no Worker (aviso na própria gaveta).

type IdPixel = { id: string; token?: string; apelido?: string; teste?: string; temToken?: boolean; finalToken?: string };
export type Pixel = {
  id?: string; nome: string; tipo: 'meta' | 'tiktok' | 'kwai' | 'taboola'; ativo?: boolean; ids: IdPixel[];
  lead: boolean; atc: boolean | string; ic: boolean; icRegra: 'texto' | 'css' | 'url' | 's2s'; icMatch: string[]; icAuto: boolean;
  compra: 'aprovadas' | 'pendentes'; valor: 'venda' | 'comissao'; ip: 'v6v4' | 'v6' | 'nenhum';
  tiktokCompra: boolean; kwaiCompra: boolean; web: boolean; dominio: 'qualquer' | 'especifico';
};
export const ROTULO_TIPO: Record<string, string> = { meta: 'Meta', tiktok: 'TikTok', kwai: 'Kwai', taboola: 'Taboola', google: 'Google' };

const novo = (tipo: Pixel['tipo']): Pixel => ({
  nome: '', tipo, ids: [], lead: false, atc: tipo === 'kwai' ? 'desabilitado' : false, ic: true, icRegra: 'texto', icMatch: [], icAuto: true,
  compra: 'aprovadas', valor: 'venda', ip: 'v6v4', tiktokCompra: false, kwaiCompra: false, web: true, dominio: 'qualquer',
});

// Cores medidas na tela da UTMify: gaveta #283046, rótulo #d0d2d6 12px, campo com borda #404656, botão "Adicionar" #343d55.
const rotulo = 'block text-[12px] text-[#d0d2d6] mb-1';
const secao = 'text-[19.6px] leading-tight font-normal text-[#d0d2d6] pt-2';
const campo = `${inp} w-full`;
const btnCinza = 'inline-flex items-center rounded-[5px] bg-[#343d55] text-[#b4b7bd] px-4 py-2 text-sm hover:brightness-110 cursor-pointer';
const DICA_ENVIO = 'Escolha quando você quer enviar o evento de Purchase. Você pode tanto enviar apenas em vendas aprovadas, ou enviar em vendas pendentes e aprovadas.';
const DICA_VALOR = 'Escolha se você quer enviar o valor cheio da venda ou apenas o valor de comissão.';
const DICA_PRODUTO = "Selecione os produtos onde você quer enviar Purchase. Selecione 'Qualquer' para enviar para todos.";

function Info({ dica }: { dica: string }) {
  return <span title={dica} aria-label={dica} className="ml-1 inline-flex w-3.5 h-3.5 items-center justify-center rounded-full border border-[#b4b7bd] text-[9px] text-[#b4b7bd] cursor-help align-middle">i</span>;
}

function Sel({ label, valor, onChange, opcoes, dica }: { label: string; valor: string; onChange: (v: string) => void; opcoes: [string, string][]; dica?: string }) {
  return (
    <label className="block">
      <span className={rotulo}>{label}{dica && <Info dica={dica} />}</span>
      <select value={valor} onChange={(e) => onChange(e.target.value)} className={campo}>
        <option value="" disabled>Selecione uma opção</option>
        {opcoes.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
      </select>
    </label>
  );
}
const HAB: [string, string][] = [['1', 'Habilitado'], ['0', 'Desabilitado']];
const b2s = (b: boolean) => (b ? '1' : '0');

/** Lista dos pixels salvos (cartão igual ao da UTMify: Nome, ID, Tipo, Produto, Status + menu ⋮). */
export function CartoesPixels({ produto, rotuloProduto, versao, onEditar }: { produto: string; rotuloProduto: string; versao: number; onEditar: (p: Pixel) => void }) {
  const [lista, setLista] = useState<Pixel[] | null>(null);
  const [menu, setMenu] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const carregar = useCallback(() => {
    fetchAuthJson<{ pixels: Pixel[] }>(`/api/products/pixels?product_id=${encodeURIComponent(produto)}`).then((r) => setLista(r.pixels)).catch((e) => setErro(String(e?.message || e)));
  }, [produto]);
  useEffect(() => { carregar(); }, [carregar, versao]);

  const acao = async (corpo: Record<string, unknown>) => {
    setMenu(null);
    const r = await post('/api/products/pixels', { product: produto, ...corpo });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) setErro(j.error || 'Erro ao gravar.'); else setLista(j.pixels);
  };

  if (erro) return <p className="text-xs text-red-400">Pixels: {erro}</p>;
  return (
    <>
      {(lista || []).map((p) => (
        <div key={p.id} className={`${itemLista} flex items-start gap-3`}>
          <div className="flex-1 min-w-0 text-sm text-[#b4b7bd] space-y-0.5">
            <p className="font-semibold text-[#d0d2d6]">{p.nome}</p>
            <p className="truncate">ID: {p.ids.map((i) => i.apelido || i.id).join(', ') || '—'}</p>
            <p>Tipo: {ROTULO_TIPO[p.tipo]}</p>
            <p>Produto: {rotuloProduto}</p>
            <p>Status: <span className={p.ativo === false ? 'text-[#82868b]' : 'text-[#28C76F]'}>{p.ativo === false ? 'Desativado' : 'Ativado'}</span></p>
          </div>
          <div className="relative">
            <button onClick={() => setMenu(menu === p.id ? null : p.id!)} aria-label={`Opções do pixel ${p.nome}`} className="text-[#6e6b7b] hover:text-white cursor-pointer"><MoreVertical className="w-4 h-4" /></button>
            {menu === p.id && (
              <div className="absolute right-0 top-6 z-20 bg-[#283046] rounded-md shadow-[0_4px_24px_0_rgba(34,41,47,0.24)] border border-[#3b4253] text-sm min-w-[170px] py-1">
                <button onClick={() => acao({ acao: 'ativo', id: p.id, ativo: p.ativo === false })} className="block w-full text-left px-4 py-2 hover:bg-white/5 text-[#d0d2d6] cursor-pointer">{p.ativo === false ? 'Ativar Pixel' : 'Desativar Pixel'}</button>
                <button onClick={() => { setMenu(null); onEditar(p); }} className="block w-full text-left px-4 py-2 hover:bg-white/5 text-[#d0d2d6] cursor-pointer">Editar Dados</button>
                <button onClick={() => { if (confirm(`Deletar o pixel "${p.nome}"?`)) acao({ acao: 'apagar', id: p.id }); }} className="block w-full text-left px-4 py-2 hover:bg-white/5 text-[#EA5455] cursor-pointer">Deletar Pixel</button>
              </div>
            )}
          </div>
        </div>
      ))}
    </>
  );
}

/** Corpo da gaveta para Meta/TikTok/Kwai/Taboola. O select "Tipo de Pixel" fica no pai (PixelGoogle). */
export function FormPixel({ produto, rotuloProduto, tipo, inicial, onSalvo }: { produto: string; rotuloProduto: string; tipo: Pixel['tipo']; inicial?: Pixel | null; onSalvo: () => void }) {
  const [p, setP] = useState<Pixel>(() => (inicial && inicial.tipo === tipo ? inicial : novo(tipo)));
  const [rascunho, setRascunho] = useState<IdPixel | null>(null); // linha "Adicionar" aberta (ID, Token, …)
  const [regraTxt, setRegraTxt] = useState('');
  const [salvando, setSalvando] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  useEffect(() => { setP((x) => ({ ...novo(tipo), ...(inicial && inicial.tipo === tipo ? inicial : {}), nome: x.nome || inicial?.nome || '' })); setRascunho(null); }, [tipo, inicial]);
  const mudar = (parcial: Partial<Pixel>) => setP((x) => ({ ...x, ...parcial }));

  const rotuloTipo = ROTULO_TIPO[tipo];
  const temIc = tipo !== 'kwai';
  const temLead = tipo === 'meta';
  const temAtc = tipo === 'meta' || tipo === 'kwai' || tipo === 'taboola';
  const temIp = tipo === 'meta';
  const ph = { texto: ['Marcar se o botão de compra contém', 'COMPRAR AGORA'], css: ['Marcar se o CSS do botão contém', 'classe-css'], url: ['Marcar se o botão de compra contém a URL do checkout', 'pay.exemplo.com/checkout/abc'] } as const;

  const confirmarId = () => {
    if (!rascunho?.id?.trim()) return;
    mudar({ ids: [...p.ids.filter((i) => i.id !== rascunho.id.trim()), { ...rascunho, id: rascunho.id.trim() }] });
    setRascunho(null);
  };
  const salvar = async () => {
    setSalvando(true); setMsg(null);
    const r = await post('/api/products/pixels', { product: produto, acao: 'salvar', pixel: p });
    const j = await r.json().catch(() => ({}));
    setSalvando(false);
    if (!r.ok) { setMsg({ ok: false, t: j.error || 'Erro ao salvar.' }); return; }
    setMsg({ ok: true, t: 'Pixel salvo. Entra na página em até 1 minuto.' });
    onSalvo();
  };
  const podeSalvar = !!p.nome.trim() && (tipo === 'taboola' || p.ids.length > 0) && !salvando;

  return (
    <>
      <div className="flex-1 overflow-y-auto p-5 space-y-4 text-sm">
        <label className="block"><span className={rotulo}>Nome</span><input value={p.nome} onChange={(e) => mudar({ nome: e.target.value })} placeholder="Meu Pixel" className={campo} /></label>

        {tipo !== 'taboola' && (
          <div className="space-y-2">
            <p className={secao}>{tipo === 'meta' ? 'Pixels da Meta' : `Pixel do ${rotuloTipo}`}</p>
            {p.ids.map((i) => (
              <div key={i.id} className="flex items-center gap-2 rounded-[5px] border border-[#404656] px-3 py-2 text-[#b4b7bd]">
                <span className="flex-1 truncate">{i.apelido ? `${i.apelido} · ` : ''}{i.id}{(i.token || i.temToken) ? ` · token ${i.token ? 'novo' : '••••' + (i.finalToken || '')}` : ' · sem token'}</span>
                <button onClick={() => setRascunho({ ...i, token: '' })} className="text-xs underline cursor-pointer">editar</button>
                <button onClick={() => mudar({ ids: p.ids.filter((x) => x.id !== i.id) })} aria-label={`Remover ${i.id}`} className="cursor-pointer"><X className="w-3.5 h-3.5" /></button>
              </div>
            ))}
            {rascunho ? (
              <div className="space-y-3 rounded-[5px] border border-[#404656] p-3">
                <label className="block"><span className={rotulo}>ID do Pixel {rotuloTipo}</span><input value={rascunho.id} onChange={(e) => setRascunho({ ...rascunho, id: e.target.value })} placeholder={tipo === 'tiktok' ? 'CABCDEF1234567890XYZ' : '1234567890123456'} className={campo} /></label>
                <label className="block"><span className={rotulo}>Token</span><input type="password" autoComplete="off" value={rascunho.token || ''} onChange={(e) => setRascunho({ ...rascunho, token: e.target.value })} placeholder={rascunho.temToken ? 'Deixe vazio para manter o token salvo' : tipo === 'meta' ? 'Token da API de Conversões' : `Token do Pixel ${rotuloTipo}`} className={campo} /></label>
                {tipo === 'tiktok' && <Sel label="Ativar purchase" valor={b2s(p.tiktokCompra)} onChange={(v) => mudar({ tiktokCompra: v === '1' })} opcoes={HAB} />}
                {(tipo === 'tiktok' || tipo === 'kwai') && <label className="block"><span className={rotulo}>{tipo === 'tiktok' ? 'Código de teste' : 'Token de teste'}</span><input value={rascunho.teste || ''} onChange={(e) => setRascunho({ ...rascunho, teste: e.target.value })} placeholder={tipo === 'tiktok' ? 'Código de teste' : 'Token de teste'} className={campo} /></label>}
                <label className="block"><span className={rotulo}>Apelido (opcional)</span><input value={rascunho.apelido || ''} onChange={(e) => setRascunho({ ...rascunho, apelido: e.target.value })} placeholder="Apelido para identificar o Pixel" className={campo} /></label>
                <div className="flex gap-2 justify-end">
                  <button onClick={() => setRascunho(null)} className={btnCinza}>Fechar</button>
                  <button onClick={confirmarId} className={`${btnAzul} !py-2`}>Confirmar</button>
                </div>
              </div>
            ) : (
              <button onClick={() => setRascunho({ id: '', token: '', apelido: '', teste: '' })} className={btnCinza}>Adicionar</button>
            )}
          </div>
        )}

        {temLead && <div className="space-y-2"><p className={secao}>Regra de Lead</p><Sel label="Envio de Lead" valor={b2s(p.lead)} onChange={(v) => mudar({ lead: v === '1' })} opcoes={HAB} /></div>}

        {temAtc && (
          <div className="space-y-2">
            <p className={secao}>Regra de Add To Cart</p>
            {tipo === 'kwai'
              ? <Sel label="Envio de Add To Cart" valor={String(p.atc)} onChange={(v) => mudar({ atc: v })} opcoes={[['desabilitado', 'Desabilitado'], ['pix', 'Marcar no evento de Pix Gerado'], ['botao', 'Marcar quando clicar em um botão'], ['whatsapp', 'Marcar ao iniciar conversa no WhatsApp']]} />
              : <Sel label="Envio de Add To Cart" valor={b2s(!!p.atc)} onChange={(v) => mudar({ atc: v === '1' })} opcoes={HAB} />}
          </div>
        )}

        {temIc && (
          <div className="space-y-2">
            <p className={secao}>Regra de Initiate Checkout</p>
            <Sel label="Envio de Initiate Checkout" valor={b2s(p.ic)} onChange={(v) => mudar({ ic: v === '1' })} opcoes={HAB} />
            {p.ic && (
              <>
                <Sel label="Regra de Detecção" valor={p.icRegra} onChange={(v) => mudar({ icRegra: v as Pixel['icRegra'], icMatch: [] })} opcoes={[['texto', 'Contém texto'], ['css', 'Contém CSS'], ['url', 'Contém URL'], ['s2s', 'S2S Postback']]} />
                {p.icRegra !== 's2s' ? (
                  <>
                    <label className="block"><span className={rotulo}>{ph[p.icRegra][0]}</span><input value={regraTxt} onChange={(e) => setRegraTxt(e.target.value)} placeholder={ph[p.icRegra][1]} className={campo} /></label>
                    {p.icMatch.length > 0 && <div className="flex flex-wrap gap-1">{p.icMatch.map((m) => <span key={m} className="inline-flex items-center gap-1 rounded bg-[#343d55] px-2 py-0.5 text-xs text-[#d0d2d6]">{m}<button onClick={() => mudar({ icMatch: p.icMatch.filter((x) => x !== m) })} aria-label={`Remover ${m}`} className="cursor-pointer"><X className="w-3 h-3" /></button></span>)}</div>}
                    <button onClick={() => { const t = regraTxt.trim(); if (t && !p.icMatch.includes(t)) mudar({ icMatch: [...p.icMatch, t] }); setRegraTxt(''); }} className={btnCinza}>Adicionar</button>
                  </>
                ) : <p className="text-[11px] text-[#676d7d]">O checkout é marcado pelo webhook da plataforma (Pix gerado ou checkout abandonado), não pelo clique na página.</p>}
                <Sel label="Detecção automática por palavras-chave" valor={b2s(p.icAuto)} onChange={(v) => mudar({ icAuto: v === '1' })} opcoes={HAB} />
              </>
            )}
          </div>
        )}

        <div className="space-y-2">
          <p className={secao}>Regra de Purchase</p>
          <Sel label="Configuração de envio" dica={DICA_ENVIO} valor={p.compra} onChange={(v) => mudar({ compra: v as Pixel['compra'] })} opcoes={[['aprovadas', 'Apenas vendas aprovadas'], ['pendentes', 'Vendas pendentes e aprovadas']]} />
          {tipo === 'kwai' && <Sel label="Ativar purchase" valor={b2s(p.kwaiCompra)} onChange={(v) => mudar({ kwaiCompra: v === '1' })} opcoes={HAB} />}
          <Sel label="Valor do Envio" dica={DICA_VALOR} valor={p.valor} onChange={(v) => mudar({ valor: v as Pixel['valor'] })} opcoes={[['venda', 'Valor da venda'], ['comissao', 'Apenas comissão']]} />
          <div><span className={rotulo}>Produto<Info dica={DICA_PRODUTO} /></span><p className={`${campo} border-[#3b4253]`}>{rotuloProduto}</p></div>
        </div>

        {temIp && <div className="space-y-2"><p className={secao}>Envio de IP nos eventos</p><Sel label="Configuração de Endereço IP" valor={p.ip} onChange={(v) => mudar({ ip: v as Pixel['ip'] })} opcoes={[['v6v4', 'Enviar IPv6 se houver. Enviar IPv4 se não houver IPv6'], ['v6', 'Apenas IPv6'], ['nenhum', 'Não enviar IP']]} /></div>}

        {tipo === 'tiktok' && (
          <div className="space-y-2">
            <p className={secao}>Envio de Eventos do pixel</p>
            <Sel label="Configuração de domínio" valor={p.dominio} onChange={(v) => mudar({ dominio: v as Pixel['dominio'] })} opcoes={[['qualquer', 'Enviar para qualquer domínio'], ['especifico', 'Enviar para um domínio específico']]} />
            <Sel label="Envio de eventos web" valor={b2s(p.web)} onChange={(v) => mudar({ web: v === '1' })} opcoes={HAB} />
          </div>
        )}

        {(tipo === 'kwai' || tipo === 'taboola') && <p className="text-[11px] text-amber-300">{rotuloTipo}: os dados ficam salvos, mas o envio de eventos para o {rotuloTipo} ainda não está ligado no rastreio.</p>}
        {msg && <p className={`text-xs ${msg.ok ? 'text-[#28C76F]' : 'text-red-400'}`}>{msg.t}</p>}
      </div>
      <div className="p-5 border-t border-[#3b4253]">
        <button onClick={salvar} disabled={!podeSalvar} className={`w-full rounded-[5px] py-2.5 text-sm font-medium text-white ${podeSalvar ? 'bg-[#005AE3] hover:brightness-110 cursor-pointer' : 'bg-[#82868b] cursor-not-allowed'}`}>{salvando ? 'Salvando…' : 'Salvar Dados'}</button>
      </div>
    </>
  );
}
