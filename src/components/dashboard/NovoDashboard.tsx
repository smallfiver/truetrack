'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { X } from 'lucide-react';
import { inp } from '@/lib/ui';
import { fetchAuth, fetchAuthJson } from '@/lib/auth';
import { configPadrao, type ConfigProduto } from '@/lib/produto-config';

// "Criar Dashboard" no padrão da UTMify (drawer à direita). Um dashboard = um produto: cria o produto,
// guarda meta de CPA e as preferências de exibição, e abre o dash dele. Frete/juros não entram: é
// infoproduto. Fuso e moeda são só exibição — as vendas continuam convertidas sozinhas pra BRL.
export const FUSOS = [
  ['America/Sao_Paulo', 'GMT-3 · Brasília'], ['America/Mexico_City', 'GMT-6 · Cidade do México'], ['America/Bogota', 'GMT-5 · Bogotá / Lima'],
  ['America/New_York', 'GMT-5 · Nova York'], ['Europe/Lisbon', 'GMT+0 · Lisboa'], ['Europe/Rome', 'GMT+1 · Roma / Madri'],
];
export const MOEDAS = ['BRL', 'USD', 'EUR', 'MXN', 'COP', 'ARS', 'CLP', 'PEN'];
const ETAPAS = [['front', 'Produto principal (tem dashboard próprio)'], ['order_bump', 'Order bump'], ['upsell', 'Upsell'], ['downsell', 'Downsell']];

const separar = (s: string) => s.split(/[\n,;]+/).map((t) => t.trim()).filter(Boolean);

export function NovoDashboard({ aberto, onFechar }: { aberto: boolean; onFechar: () => void }) {
  const router = useRouter();
  const [f, setF] = useState({ nome: '', descricao: '', etapa: 'front', ids: '', cpa: '', fuso: 'America/Sao_Paulo', moeda: 'BRL' });
  const [conflitos, setConflitos] = useState<{ token: string; motivo: string }[]>([]);
  const J = { 'content-type': 'application/json' };
  const [erro, setErro] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);
  const [criado, setCriado] = useState<{ nome: string; principal: boolean; ids: number } | null>(null);
  const set = (k: keyof typeof f, v: string) => setF({ ...f, [k]: v });

  const conferir = async () => {
    const tokens = separar(f.ids);
    if (!tokens.length) { setConflitos([]); return; }
    try {
      const r = await fetchAuthJson<{ problemas: { token: string; motivo: string }[] }>('/api/products', { method: 'POST', headers: J, body: JSON.stringify({ action: 'check', tokens }) });
      setConflitos(r.problemas || []);
    } catch { /* a criação confere de novo */ }
  };

  const criar = async () => {
    setErro(null); setSalvando(true);
    try {
      const r = await fetchAuth('/api/products', { method: 'POST', headers: J, body: JSON.stringify({ action: 'create', name: f.nome.trim(), kind: f.etapa, tokens: separar(f.ids) }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error ? `${j.error}${j.problemas ? ': ' + j.problemas.map((p: { token: string; motivo: string }) => `${p.token} (${p.motivo})`).join(', ') : ''}` : 'Não consegui criar.');
      const nome = j.product?.key || f.nome.trim();
      const cpa = Number(f.cpa.replace(',', '.'));
      if (cpa > 0) await fetchAuth('/api/products', { method: 'POST', headers: J, body: JSON.stringify({ action: 'update', product: nome, cpa_target: cpa }) });
      const cfg: ConfigProduto = { ...configPadrao(), exibicao: { descricao: f.descricao.trim(), fuso: f.fuso, moeda: f.moeda } };
      await fetchAuth('/api/products/config', { method: 'POST', headers: J, body: JSON.stringify({ product: nome, config: cfg }) });
      setCriado({ nome, principal: f.etapa === 'front', ids: separar(f.ids).length });
    } catch (e) {
      setErro(String((e as Error)?.message || e));
    } finally { setSalvando(false); }
  };

  if (!aberto) return null;
  const rot = (t: string) => <span className="text-[11px] uppercase tracking-wide text-zinc-500">{t}</span>;
  const abrir = () => { onFechar(); router.push(criado?.principal ? `/dashboard/products/${encodeURIComponent(criado.nome)}/integracoes` : '/dashboard/avancado?aba=produtos'); router.refresh(); };
  if (criado) {
    const base = `/dashboard/products/${encodeURIComponent(criado.nome)}`;
    return (
      <>
        <div className="fixed inset-0 bg-black/50 z-40" onClick={abrir} />
        <aside className="fixed right-0 top-0 h-full w-full max-w-md z-50 bg-[#161D31] border-l border-white/10 shadow-2xl flex flex-col">
          <div className="flex items-center gap-2 px-5 py-4 border-b border-white/8">
            <h3 className="text-sm font-semibold text-zinc-100 flex-1">Dashboard criado: {criado.nome}</h3>
            <button onClick={abrir} className="text-zinc-400 hover:text-white cursor-pointer"><X className="w-4 h-4" /></button>
          </div>
          <div className="flex-1 overflow-y-auto p-5 space-y-4">
            <p className="text-xs text-zinc-300">Pra ele começar a rastrear faltam 3 coisas — o painel não faz sozinho:</p>
            <ol className="space-y-3">
              <li className="rounded-lg border border-white/10 p-3 space-y-1">
                <p className="text-sm text-zinc-100">1. Identificadores {criado.ids > 0 ? <span className="text-[#28C76F] text-[11px]">{criado.ids} cadastrado(s)</span> : <span className="text-amber-300 text-[11px]">nenhum ainda</span>}</p>
                <p className="text-[11px] text-zinc-500">Domínio das páginas + UUID do checkout. É o que faz visita e venda caírem neste dashboard. Completa em Integrações → Webhooks.</p>
              </li>
              <li className="rounded-lg border border-white/10 p-3 space-y-1">
                <p className="text-sm text-zinc-100">2. Script nas páginas <span className="text-amber-300 text-[11px]">pendente</span></p>
                <p className="text-[11px] text-zinc-500">O GTM dedicado é gerado pelo tracking-setup-agent (<code>containers-por-produto</code>) — peça pra rodar. Depois o script aparece em Integrações → UTMs pra colar nas páginas.</p>
              </li>
              <li className="rounded-lg border border-white/10 p-3 space-y-1">
                <p className="text-sm text-zinc-100">3. Webhook na plataforma de pagamento <span className="text-amber-300 text-[11px]">pendente</span></p>
                <p className="text-[11px] text-zinc-500">Integrações → Webhooks → Adicionar Webhook → copiar a URL e colar na plataforma, marcando este produto e todos os eventos.</p>
              </li>
            </ol>
            {!criado.principal && <p className="text-[11px] text-zinc-500">Bump/upsell não têm dashboard próprio: entram no do produto principal.</p>}
          </div>
          <div className="p-5 border-t border-white/8 flex gap-2">
            <button onClick={abrir} className="flex-1 py-2.5 rounded-lg bg-[#005AE3] text-white text-sm font-semibold cursor-pointer">{criado.principal ? 'Abrir Integrações do dashboard' : 'Fechar'}</button>
            {criado.principal && <Link href={base} onClick={onFechar} className="py-2.5 px-4 rounded-lg border border-white/15 text-sm text-zinc-200">Resumo</Link>}
          </div>
        </aside>
      </>
    );
  }
  return (
    <>
      <div className="fixed inset-0 bg-black/50 z-40" onClick={onFechar} />
      <aside className="fixed right-0 top-0 h-full w-full max-w-md z-50 bg-[#161D31] border-l border-white/10 shadow-2xl flex flex-col">
        <div className="flex items-center gap-2 px-5 py-4 border-b border-white/8">
          <h3 className="text-sm font-semibold text-zinc-100 flex-1">Criar Dashboard</h3>
          <button onClick={onFechar} className="text-zinc-400 hover:text-white cursor-pointer"><X className="w-4 h-4" /></button>
        </div>
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          <label className="block space-y-1">{rot('Nome')}<input autoFocus value={f.nome} onChange={(e) => set('nome', e.target.value)} placeholder="Ex.: PD8 - Oração dos Anjos" className={`${inp} w-full`} /></label>
          <label className="block space-y-1">{rot('Descrição (opcional)')}<input value={f.descricao} onChange={(e) => set('descricao', e.target.value)} className={`${inp} w-full`} /></label>
          <label className="block space-y-1">{rot('Tipo')}
            <select value={f.etapa} onChange={(e) => set('etapa', e.target.value)} className={`${inp} w-full`}>{ETAPAS.map(([v, l]) => <option key={v} value={v} className="bg-[#283046]">{l}</option>)}</select>
          </label>
          <label className="block space-y-1">{rot('Identificadores — domínio da página, UUID do checkout ou código do produto')}
            <textarea value={f.ids} onChange={(e) => set('ids', e.target.value)} onBlur={conferir} rows={3} placeholder={'oracao.meusite.shop\n7f3a2c1e-…'} className={`${inp} w-full font-mono text-xs`} />
            <span className="text-[11px] text-zinc-500">Um por linha. É o que faz a venda e a visita caírem neste dashboard. Dá pra completar depois em Integrações.</span>
          </label>
          {conflitos.length > 0 && <p className="text-xs text-red-400">{conflitos.map((c) => `"${c.token}": ${c.motivo}`).join(' · ')}</p>}
          <div className="grid grid-cols-2 gap-3">
            <label className="block space-y-1">{rot('Meta de CPA (R$)')}<input value={f.cpa} onChange={(e) => set('cpa', e.target.value)} inputMode="decimal" placeholder="45" className={`${inp} w-full`} /></label>
            <label className="block space-y-1">{rot('Moeda (exibição)')}
              <select value={f.moeda} onChange={(e) => set('moeda', e.target.value)} className={`${inp} w-full`}>{MOEDAS.map((m) => <option key={m} value={m} className="bg-[#283046]">{m}</option>)}</select>
            </label>
          </div>
          <label className="block space-y-1">{rot('Fuso horário (exibição)')}
            <select value={f.fuso} onChange={(e) => set('fuso', e.target.value)} className={`${inp} w-full`}>{FUSOS.map(([v, l]) => <option key={v} value={v} className="bg-[#283046]">{l}</option>)}</select>
          </label>
          <p className="text-[11px] text-zinc-500">Depois de criar: o GA4 e o GTM dedicados são gerados pelo tracking-setup-agent (<code>propriedades-por-produto</code> / <code>containers-por-produto</code>) e aparecem em Integrações → UTMs.</p>
          {erro && <p className="text-xs text-red-400">{erro}</p>}
        </div>
        <div className="p-5 border-t border-white/8">
          <button onClick={criar} disabled={salvando || f.nome.trim().length < 3 || conflitos.length > 0} className="w-full py-2.5 rounded-lg bg-[#005AE3] text-white text-sm font-semibold cursor-pointer disabled:opacity-40">{salvando ? 'Criando…' : 'Criar Dashboard'}</button>
        </div>
      </aside>
    </>
  );
}
