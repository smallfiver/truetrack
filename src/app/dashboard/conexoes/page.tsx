'use client';

import { useRouter } from 'next/navigation';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Plug, RefreshCw, Copy, Check, ChevronDown, AlertTriangle } from 'lucide-react';
import { fetchAuthJson } from '@/lib/auth';
import { brl0 as brl, card } from '@/lib/ui';

type Nivel = 'verde' | 'amarelo' | 'vermelho' | 'cinza';
type Plataforma = {
  id: string; nome: string; emUso: boolean; url: string; nivel: Nivel; veredito: string; acao: string | null;
  precisaChave: boolean; faltamChaves: string[]; vendas7: number; vendas30: number; tiposEvento30: number;
};
type ProdutoLinha = {
  name: string; label: string; kind: string; nivel: Nivel; veredito: string; acao: string | null;
  vendas7: number; vendas30: number; plataformas: string[]; dominios: number; checkouts: number;
  visitantes7: number; checkouts7: number; gasto7: number; campanhas: number;
};
type Dados = {
  plataformas: Plataforma[];
  produtos: ProdutoLinha[];
  semProduto: { nome: string; vendas30: number }[];
  dominiosSemProduto: { dominio: string; campanhas: number }[];
  contas: { conectadas: number; vivas: number; suspensas: number; semAcao: string[]; vendasSemConta7: { conta: string; vendas: number }[] };
  resumo: { plataformasOk: number; plataformasEmUso: number; produtosComProblema: number };
};

const COR: Record<Nivel, { bola: string; texto: string; rotulo: string }> = {
  verde: { bola: 'bg-[#005AE3]', texto: 'text-[#E4E6EB]', rotulo: 'ligado' },
  amarelo: { bola: 'bg-amber-400', texto: 'text-amber-300', rotulo: 'atenção' },
  vermelho: { bola: 'bg-red-500', texto: 'text-red-400', rotulo: 'desligado' },
  cinza: { bola: 'bg-zinc-600', texto: 'text-zinc-500', rotulo: 'sem uso' },
};
const ETAPA: Record<string, string> = { front: '', order_bump: 'bump', upsell: 'upsell', downsell: 'downsell' };

function Bola({ nivel }: { nivel: Nivel }) {
  return <span className={`inline-block w-2.5 h-2.5 rounded-full shrink-0 ${COR[nivel].bola}`} />;
}

function Copiar({ texto }: { texto: string }) {
  const [ok, setOk] = useState(false);
  return (
    <button
      onClick={() => { void navigator.clipboard?.writeText(texto).then(() => { setOk(true); setTimeout(() => setOk(false), 1800); }); }}
      className="px-2.5 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-xs text-zinc-200 cursor-pointer flex items-center gap-1 shrink-0"
    >
      {ok ? <Check className="w-3.5 h-3.5 text-[#28C76F]" /> : <Copy className="w-3.5 h-3.5" />} {ok ? 'copiado' : 'copiar'}
    </button>
  );
}

function PlataformaBox({ p }: { p: Plataforma }) {
  return (
    <div className="rounded-xl border border-white/8 bg-[#161D31]/60 p-4 space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <Bola nivel={p.nivel} />
        <h4 className="text-sm font-semibold text-zinc-100">{p.nome}</h4>
        <span className={`text-[11px] ${COR[p.nivel].texto}`}>{COR[p.nivel].rotulo}</span>
        <span className="ml-auto text-[11px] text-zinc-500">{p.vendas7} venda(s) em 7 dias · {p.vendas30} em 30</span>
      </div>
      <p className="text-xs text-zinc-300">{p.veredito}</p>
      {p.acao && <p className="text-xs text-amber-200/90">→ {p.acao}</p>}
      <div className="flex items-center gap-2">
        <code className="flex-1 min-w-0 truncate text-[11px] text-zinc-400 bg-black/30 rounded-lg px-2.5 py-1.5">{p.url}</code>
        <Copiar texto={p.url} />
      </div>
    </div>
  );
}

export function ConexoesConteudo() {
  const [d, setD] = useState<Dados | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [carregando, setCarregando] = useState(false);
  const [outras, setOutras] = useState(false);
  const [parados, setParados] = useState(false);

  const load = useCallback(() => {
    setCarregando(true); setErr(null);
    fetchAuthJson<Dados>('/api/conexoes')
      .then(setD).catch((e) => setErr(String(e?.message || e))).finally(() => setCarregando(false));
  }, []);
  useEffect(() => { load(); }, [load]);

  const emUso = d?.plataformas.filter((p) => p.emUso) || [];
  const resto = d?.plataformas.filter((p) => !p.emUso) || [];
  const ativos = d?.produtos.filter((p) => p.nivel !== 'cinza') || [];
  const semUso = d?.produtos.filter((p) => p.nivel === 'cinza') || [];

  return (
      <div className="space-y-4">
        <div className={`${card} flex items-center justify-between gap-3`}>
          <h3 className="text-sm font-semibold text-zinc-100 flex items-center gap-2">
            <Plug className="w-4 h-4 text-[#E4E6EB]" /> Plataformas e contas ligadas ao painel
            <span className="text-zinc-500 cursor-help" title="O painel só mostra o que chega até ele. A venda entra pelo webhook da plataforma de pagamento — um webhook por CONTA da plataforma, não por produto: o mesmo webhook da Kirvano cobre todos os produtos daquela conta. Duas contas na mesma plataforma = cadastrar a URL nas duas. As luzes abaixo medem o que realmente chegou no banco, não o que foi configurado.">ⓘ</span>
          </h3>
          <button onClick={load} disabled={carregando} className="text-xs text-zinc-400 hover:text-white cursor-pointer flex items-center gap-1 shrink-0">
            <RefreshCw className={`w-3.5 h-3.5 ${carregando ? 'animate-spin' : ''}`} /> conferir de novo
          </button>
        </div>

        {err && <p className="text-sm text-red-400">{err}</p>}
        {!d && !err && <p className="text-sm text-zinc-400">Conferindo as conexões…</p>}

        {d && (
          <>
            <div className={`${card} flex flex-wrap gap-x-8 gap-y-3`}>
              <div><p className="text-xs text-zinc-400">Plataformas ligadas</p>
                <p className={`text-2xl font-bold tabular-nums ${d.resumo.plataformasOk === d.resumo.plataformasEmUso ? 'text-[#28C76F]' : 'text-amber-300'}`}>{d.resumo.plataformasOk} de {d.resumo.plataformasEmUso}</p></div>
              <div><p className="text-xs text-zinc-400">Produtos com tráfego e sem venda</p>
                <p className={`text-2xl font-bold tabular-nums ${d.resumo.produtosComProblema ? 'text-red-400' : 'text-[#28C76F]'}`}>{d.resumo.produtosComProblema}</p></div>
              <div><p className="text-xs text-zinc-400">Contas Google ativas</p>
                <p className="text-2xl font-bold tabular-nums text-zinc-100">{d.contas.vivas}<span className="text-sm text-zinc-500"> · {d.contas.suspensas} suspensas</span></p></div>
            </div>

            {/* 1 — plataformas */}
            <div className={`${card} space-y-3`}>
              <h3 className="text-sm font-semibold text-zinc-100">1 · Plataformas de pagamento <span className="text-zinc-500 font-normal">— é por aqui que a venda entra</span></h3>
              <div className="grid gap-3 lg:grid-cols-2">{emUso.map((p) => <PlataformaBox key={p.id} p={p} />)}</div>
              <p className="text-[11px] text-zinc-500">
                Na plataforma: cole a URL no cadastro de webhook e marque <b>todos os eventos</b> (compra aprovada, pix gerado, cartão recusado, abandono, reembolso, chargeback).
                Depois faça uma compra de teste e clique em “conferir de novo” — a luz fica verde quando o evento chega.
              </p>
              <button onClick={() => setOutras(!outras)} className="text-xs text-zinc-400 hover:text-white cursor-pointer flex items-center gap-1">
                <ChevronDown className={`w-3.5 h-3.5 transition-transform ${outras ? 'rotate-180' : ''}`} /> outras plataformas suportadas ({resto.length})
              </button>
              {outras && <div className="grid gap-3 lg:grid-cols-2">{resto.map((p) => <PlataformaBox key={p.id} p={p} />)}</div>}
            </div>

            {/* 2 — produtos */}
            <div className={`${card} space-y-3`}>
              <h3 className="text-sm font-semibold text-zinc-100">2 · Produtos <span className="text-zinc-500 font-normal">— a venda está chegando e sendo reconhecida?</span></h3>
              <div className="space-y-2">
                {ativos.map((p) => (
                  <div key={p.name} className="rounded-xl border border-white/8 bg-[#161D31]/60 p-3 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Bola nivel={p.nivel} />
                      <span className="text-sm text-zinc-100">{p.label}</span>
                      {ETAPA[p.kind] && <span className="text-[10px] px-1.5 py-0.5 rounded bg-white/8 text-zinc-400">{ETAPA[p.kind]}</span>}
                      {p.plataformas.map((pl) => <span key={pl} className="text-[10px] px-1.5 py-0.5 rounded bg-sky-500/10 text-sky-300">{pl}</span>)}
                      <span className="ml-auto text-[11px] text-zinc-500">
                        {p.dominios} domínio(s) · {p.campanhas} campanha(s){p.gasto7 > 0 ? ` · ${brl(p.gasto7)} em 7d` : ''}
                      </span>
                    </div>
                    <p className={`text-xs ${p.nivel === 'vermelho' ? 'text-red-300' : 'text-zinc-400'}`}>{p.veredito}</p>
                    {p.acao && <p className="text-xs text-amber-200/90">→ {p.acao}</p>}
                  </div>
                ))}
              </div>
              {semUso.length > 0 && (
                <>
                  <button onClick={() => setParados(!parados)} className="text-xs text-zinc-400 hover:text-white cursor-pointer flex items-center gap-1">
                    <ChevronDown className={`w-3.5 h-3.5 transition-transform ${parados ? 'rotate-180' : ''}`} /> produtos parados ({semUso.length})
                  </button>
                  {parados && <p className="text-xs text-zinc-500">{semUso.map((p) => p.label).join(' · ')}</p>}
                </>
              )}

              {d.semProduto.length > 0 && (
                <div className="rounded-xl border border-amber-500/20 bg-amber-500/5 p-3 space-y-1">
                  <p className="text-xs text-amber-200 flex items-center gap-1.5"><AlertTriangle className="w-3.5 h-3.5" /> Vendas de produto que ainda NÃO está cadastrado (30 dias)</p>
                  <p className="text-xs text-zinc-300">{d.semProduto.map((s) => `${s.nome} (${s.vendas30})`).join(' · ')}</p>
                  <p className="text-[11px] text-zinc-500">Essas vendas entram no total, mas somem de qualquer filtro por produto até o produto ser cadastrado.</p>
                </div>
              )}
              {d.dominiosSemProduto.length > 0 && (
                <div className="rounded-xl border border-amber-500/20 bg-amber-500/5 p-3 space-y-1">
                  <p className="text-xs text-amber-200 flex items-center gap-1.5"><AlertTriangle className="w-3.5 h-3.5" /> Domínios com anúncio rodando que não são de nenhum produto</p>
                  <p className="text-xs text-zinc-300">{d.dominiosSemProduto.map((s) => `${s.dominio} (${s.campanhas} campanha${s.campanhas > 1 ? 's' : ''})`).join(' · ')}</p>
                  <p className="text-[11px] text-zinc-500">O gasto dessas campanhas não entra em nenhum produto. Adicione o domínio ao produto certo.</p>
                </div>
              )}
            </div>

            {/* 3 — contas */}
            <div className={`${card} space-y-2`}>
              <h3 className="text-sm font-semibold text-zinc-100">3 · Contas do Google Ads <span className="text-zinc-500 font-normal">— é por aqui que a venda volta para o Google</span></h3>
              <p className="text-xs text-zinc-300">{d.contas.conectadas} conectadas · {d.contas.vivas} ativas · {d.contas.suspensas} suspensas.</p>
              {d.contas.vendasSemConta7.length > 0 && (
                <p className="text-xs text-red-300">
                  Vendas dos últimos 7 dias de contas que <b>não estão conectadas</b> (o Google não fica sabendo delas):{' '}
                  {d.contas.vendasSemConta7.map((c) => `${c.conta} (${c.vendas})`).join(' · ')}
                </p>
              )}
              {d.contas.semAcao.length > 0 && (
                <p className="text-xs text-amber-200/90">Contas ativas sem ação de conversão: {d.contas.semAcao.join(' · ')}</p>
              )}
              <Link href="/dashboard/contas" className="inline-block text-xs text-[#E4E6EB] hover:underline">Abrir Contas &amp; Permissões →</Link>
            </div>
          </>
        )}
      </div>
  );
}

// Conexões mora dentro do Dashboard (Integrações). O endereço antigo leva para lá.
export default function ConexoesPage() {
  const router = useRouter();
  useEffect(() => { router.replace('/dashboard/geral/integracoes'); }, [router]);
  return null;
}
