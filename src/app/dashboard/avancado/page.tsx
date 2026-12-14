'use client';

import { Suspense, useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { MoreVertical, RefreshCw } from 'lucide-react';
import { TopBar } from '@/components/dashboard/TopBar';
import { NovoDashboard } from '@/components/dashboard/NovoDashboard';
import { EditarDashboard } from '@/components/dashboard/EditarDashboard';
import { FUSOS } from '@/components/dashboard/NovoDashboard';
import { fetchAuthJson } from '@/lib/auth';
import { post, inp } from '@/lib/ui';
import { btnAzul } from '@/components/dashboard/integracoes/Abas';
import { useProduct } from '@/contexts/ProductContext';

// "Avançado" no desenho da UTMify (07/11/2026): só o cartão Dashboards, uma caixa por dashboard com menu ⋮.
type Dash = {
  id: string; nome: string; ativo: boolean; oculto: boolean; cpaTarget: number | null; descricao: string; moeda: string; fuso?: string;
  identificadores: { checkout: number; dominio: number; texto: number };
  gtm: string | null; webhooks: number; vendas30d: number; vendasTotal: number; ultimaVenda: string | null; diasSemVenda: number | null;
  receita30d: number; extras: string[]; filhos: number;
};

/** Estado do rastreamento numa palavra só; o detalhe (identificadores, script, webhooks) fica no tooltip. */
type TipoRastreio = 'ok' | 'parado' | 'zero' | 'falta';
function estadoRastreio(d: Dash): { rotulo: string; cor: string; dica: string; tipo: TipoRastreio; ponto: string } {
  const ids = d.identificadores.checkout + d.identificadores.dominio + d.identificadores.texto;
  const falta = [ids === 0 && 'identificador', !d.gtm && 'script', d.webhooks === 0 && d.vendas30d === 0 && 'webhook'].filter(Boolean) as string[];
  const dica = `${ids} identificador(es) · ${d.gtm ? `script ${d.gtm}` : 'sem script'} · ${d.webhooks > 0 ? `${d.webhooks} webhook(s)` : d.vendas30d > 0 ? 'webhook recebendo' : 'sem webhook'}`;
  if (falta.length) return { rotulo: `Falta ${falta.join(', ')}`, cor: 'bg-red-500/15 text-red-300 ring-1 ring-red-400/30', dica, tipo: 'falta', ponto: 'bg-red-400' };
  if (d.vendas30d === 0) return { rotulo: 'Sem vendas em 30 dias', cor: 'bg-white/8 text-zinc-400 ring-1 ring-white/10', dica, tipo: 'zero', ponto: 'bg-zinc-500' };
  if ((d.diasSemVenda ?? 0) >= 7) return { rotulo: `Parado há ${d.diasSemVenda} d`, cor: 'bg-amber-500/20 text-amber-300 ring-1 ring-amber-400/40', dica, tipo: 'parado', ponto: 'bg-amber-400' };
  return { rotulo: 'Rastreando', cor: 'bg-emerald-500/25 text-emerald-300 ring-1 ring-emerald-400/50 font-semibold', dica, tipo: 'ok', ponto: 'bg-emerald-400' };
}
const brl0 = (v: number) => `R$ ${Math.round(v).toLocaleString('pt-BR')}`;
const MOEDA: Record<string, string> = { BRL: 'Real Brasileiro (R$)', USD: 'Dólar Americano (US$)', EUR: 'Euro (€)' };
// Fuso no formato da caixa da UTMify: "GMT-3 | Brasília".
const fusoRotulo = (f?: string) => (FUSOS.find(([v]) => v === (f || 'America/Sao_Paulo'))?.[1] || f || '').replace(' · ', ' | ');

export default function AvancadoPage() {
  return <Suspense fallback={null}><Avancado /></Suspense>;
}

function Avancado() {
  const params = useSearchParams();
  // "+ novo dashboard" no menu chega com ?novo=1 e já abre o drawer; fechar vale até a URL mudar.
  const [fechado, setFechado] = useState<string | null>(null);
  const [abertoManual, setAbertoManual] = useState(false);
  const aberto = abertoManual || (params.get('novo') === '1' && fechado !== 'novo');
  const fechar = () => { setAbertoManual(false); setFechado('novo'); };

  const [lista, setLista] = useState<Dash[] | null>(null);
  const [outros, setOutros] = useState(0);
  const [verInativos, setVerInativos] = useState(false);
  const [menu, setMenu] = useState<string | null>(null);
  // Ocultar = só some do menu (lib/dash-ocultos.ts); o produto segue rastreando. Diferente de excluir e de desativar.
  const [verOcultos, setVerOcultos] = useState(false);
  const { refetchProducts } = useProduct();
  const ocultar = async (d: Dash, oculto: boolean) => {
    setMenu(null);
    const r = await post('/api/products', { action: 'ocultar', product: d.id, oculto });
    if (!r.ok) { setErroNome(oculto ? 'Não consegui ocultar.' : 'Não consegui mostrar de novo.'); return; }
    setErroNome(null); load(); refetchProducts();
  };
  // Renomear = só o nome exibido (label). O nome interno (chave das vendas, do GTM e do GA4) não muda.
  const [editando, setEditando] = useState<{ id: string; v: string } | null>(null);
  const [erroNome, setErroNome] = useState<string | null>(null);
  // Excluir = tira o produto de circulação (dashboard, identificadores, config, despesas, GTM).
  // As vendas e os eventos NÃO são apagados — ficam no histórico, só saem da visão do produto.
  const [excluindo, setExcluindo] = useState<string | null>(null);
  const [erroExcluir, setErroExcluir] = useState<string | null>(null);
  // Editar = drawer com nome, moeda, fuso, metas e avisos (o mesmo que o produto tem espalhado nas abas).
  const [editandoDash, setEditandoDash] = useState<Dash | null>(null);
  const salvarNome = async () => {
    if (!editando) return;
    const v = editando.v.trim();
    if (!v || v === lista?.find((d) => d.id === editando.id)?.nome) { setEditando(null); return; }
    const r = await post('/api/products', { action: 'update', product: editando.id, label: v });
    if (!r.ok) { setErroNome('Não consegui renomear.'); return; }
    setEditando(null); setErroNome(null); load();
  };
  const excluir = async (id: string) => {
    const r = await post('/api/products', { action: 'delete', product: id });
    if (!r.ok) {
      const j = await r.json().catch(() => ({} as { error?: string }));
      setErroExcluir(`Não consegui excluir. ${j?.error || ''}`.trim());
      return;
    }
    setExcluindo(null); setErroExcluir(null); load();
  };
  const load = useCallback(() => {
    fetchAuthJson<{ dashboards: Dash[]; outros: number }>('/api/products/dashboards').then((d) => { setLista(d.dashboards); setOutros(d.outros); }).catch(() => setLista([]));
  }, []);
  useEffect(() => { load(); }, [load]);

  return (
    <div className="min-h-screen">
      <TopBar title="Avançado" subtitle="Use essa tela para criar e configurar dashboards" showDateFilter={false} />
      <div className="p-4 sm:p-6">
        <NovoDashboard aberto={aberto} onFechar={() => { fechar(); load(); }} />
        {editandoDash && <EditarDashboard id={editandoDash.id} nome={editandoDash.nome} cpaTarget={editandoDash.cpaTarget} onFechar={(mudou) => { setEditandoDash(null); if (mudou) load(); }} />}

        {/* Cartão "Dashboards" no desenho da UTMify: uma caixa por dashboard, menu ⋮ em cada uma, "Novo Dashboard" no fim. */}
        <div className="lg:max-w-[50%] bg-[#283046] rounded-md shadow-[0_4px_24px_0_rgba(34,41,47,0.24)]">
          <div className="flex items-center px-5 py-5 border-b border-[#3b4253]">
            <h2 className="flex-1 text-lg font-medium text-[#d0d2d6]">Dashboards</h2>
            <button onClick={load} title="Atualizar" aria-label="Atualizar" className="text-[#b4b7bd] hover:text-white cursor-pointer"><RefreshCw className="w-5 h-5" /></button>
          </div>
          <div className="p-5 space-y-4">
            <p className="text-sm text-[#b4b7bd]">Gerencie seus dashboards:</p>
            {!lista && <p className="text-sm text-[#676d7d]">Carregando…</p>}
            {lista?.filter((d) => (verOcultos ? d.oculto : !d.oculto) && (d.ativo || verInativos)).map((d) => {
              const est = estadoRastreio(d);
              return (
                <div key={d.id} className={`relative border border-[#676d7d]/60 rounded-[5px] px-4 py-3.5 text-sm text-[#b4b7bd] space-y-0.5 ${d.ativo ? '' : 'opacity-50'}`}>
                  {editando?.id === d.id ? (
                    <span className="flex items-center gap-2">
                      <input autoFocus value={editando.v} onChange={(e) => setEditando({ id: d.id, v: e.target.value })} onKeyDown={(e) => { if (e.key === 'Enter') void salvarNome(); if (e.key === 'Escape') setEditando(null); }} className={`${inp} !py-1 w-full max-w-64`} />
                      <button onClick={salvarNome} className="text-[13px] text-[#005AE3] hover:underline cursor-pointer">salvar</button>
                      <button onClick={() => setEditando(null)} className="text-[13px] text-[#b4b7bd] hover:text-white cursor-pointer">cancelar</button>
                    </span>
                  ) : (
                    <Link href={`/dashboard/products/${encodeURIComponent(d.id)}`} className="block pr-8 font-semibold text-[#d0d2d6] hover:text-white">{d.nome}</Link>
                  )}
                  <p>{d.descricao || d.nome}</p>
                  <p className="pt-3">{fusoRotulo(d.fuso)}</p>
                  <p>{MOEDA[d.moeda] || d.moeda}</p>
                  {d.cpaTarget ? <p>Meta de CPA: R$ {d.cpaTarget}</p> : null}
                  {d.extras.length > 0 && <p>Inclui: {d.extras.join(', ')}</p>}
                  <p title={est.dica} className={est.tipo === 'ok' ? 'text-[#28C76F]' : est.tipo === 'parado' ? 'text-[#FF9F43]' : est.tipo === 'falta' ? 'text-[#EA5455]' : ''}>
                    {est.rotulo}{d.vendas30d ? ` · ${d.vendas30d} vendas · ${brl0(d.receita30d)} em 30 dias` : ''}
                  </p>
                  <div className="absolute right-3 top-3">
                    <button onClick={() => setMenu(menu === d.id ? null : d.id)} aria-label={`Opções de ${d.nome}`} className="text-[#b4b7bd] hover:text-white cursor-pointer"><MoreVertical className="w-4 h-4" /></button>
                    {menu === d.id && (
                      <>
                        <div className="fixed inset-0 z-10" onClick={() => setMenu(null)} />
                        <div className="absolute right-0 top-6 z-20 bg-[#283046] rounded-md shadow-[0_4px_24px_0_rgba(34,41,47,0.24)] border border-[#3b4253] text-sm min-w-[170px] py-1">
                          <Link href={`/dashboard/products/${encodeURIComponent(d.id)}`} className="block px-4 py-2 hover:bg-white/5 text-[#b4b7bd] hover:text-[#005AE3]">Abrir</Link>
                          <button onClick={() => { setMenu(null); setEditandoDash(d); setExcluindo(null); }} className="block w-full text-left px-4 py-2 hover:bg-white/5 text-[#b4b7bd] hover:text-[#005AE3] cursor-pointer">Editar Dados</button>
                          <button onClick={() => { setMenu(null); setEditando({ id: d.id, v: d.nome }); }} className="block w-full text-left px-4 py-2 hover:bg-white/5 text-[#b4b7bd] hover:text-[#005AE3] cursor-pointer">Renomear</button>
                          <Link href={`/dashboard/products/${encodeURIComponent(d.id)}/integracoes`} className="block px-4 py-2 hover:bg-white/5 text-[#b4b7bd] hover:text-[#005AE3]">Integrações</Link>
                          <button onClick={() => void ocultar(d, !d.oculto)} className="block w-full text-left px-4 py-2 hover:bg-white/5 text-[#b4b7bd] hover:text-[#005AE3] cursor-pointer">{d.oculto ? 'Mostrar de novo' : 'Ocultar dashboard'}</button>
                          <button onClick={() => { setMenu(null); setExcluindo(d.id); setEditando(null); }} className="block w-full text-left px-4 py-2 hover:bg-white/5 text-[#EA5455] cursor-pointer">Deletar Dashboard</button>
                        </div>
                      </>
                    )}
                  </div>
                  {excluindo === d.id && (
                    <div className="mt-2 rounded-[5px] border border-[#EA5455]/40 bg-[#EA5455]/[0.06] px-3 py-2 text-[12px] space-y-1.5">
                      <p className="text-[#d0d2d6]">Excluir o dashboard <b>{d.nome}</b>? As <b>{d.vendasTotal} venda{d.vendasTotal !== 1 ? 's' : ''}</b> já registradas <b>não são apagadas</b>: ficam salvas no histórico, mas saem da visão deste produto. Essa ação não tem volta.</p>
                      <p className="flex items-center gap-3">
                        <button onClick={() => void excluir(d.id)} className="px-2.5 py-1 rounded-[5px] bg-[#EA5455] text-white font-semibold cursor-pointer">Sim, excluir</button>
                        <button onClick={() => setExcluindo(null)} className="text-[#b4b7bd] hover:text-white cursor-pointer">cancelar</button>
                      </p>
                    </div>
                  )}
                </div>
              );
            })}
            {erroNome && <p className="text-[12px] text-[#EA5455]">{erroNome}</p>}
            {erroExcluir && <p className="text-[12px] text-[#EA5455]">{erroExcluir}</p>}
            {lista && (outros > 0 || lista.some((d) => !d.ativo)) && (
              <p className="flex flex-wrap gap-x-4 text-[12px] text-[#676d7d]">
                {outros > 0 && <span>+ {outros} bump/upsell/downsell entram na venda do funil deles, sem dashboard próprio.</span>}
                {lista.some((d) => !d.ativo) && (
                  <button onClick={() => setVerInativos(!verInativos)} className="text-[#b4b7bd] hover:text-white cursor-pointer">
                    {verInativos ? 'esconder' : 'mostrar'} desativados ({lista.filter((d) => !d.ativo).length})
                  </button>
                )}
              </p>
            )}
            {lista && (verOcultos || lista.some((d) => d.oculto)) && (
              <button onClick={() => setVerOcultos(!verOcultos)} className="block text-[13px] text-[#005AE3] hover:underline cursor-pointer">
                {verOcultos ? '← Voltar aos dashboards' : `Ocultos (${lista.filter((d) => d.oculto).length}): dashboards fora do menu, seguem rastreando`}
              </button>
            )}
            {verOcultos && lista?.every((d) => !d.oculto) && <p className="text-sm text-[#676d7d]">Nenhum dashboard oculto.</p>}
            {!verOcultos && <button onClick={() => setAbertoManual(true)} className={btnAzul}>Novo Dashboard</button>}
          </div>
        </div>
      </div>
    </div>
  );
}
