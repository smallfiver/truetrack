'use client';

import { useCallback, useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { fetchAuthJson } from '@/lib/auth';
import { card } from '@/lib/ui';
import { cn } from '@/lib/utils';
import { GoogleIcon } from '@/components/dashboard/GoogleAdsSync';
import { ComoECriada } from '@/components/dashboard/CriarTag';
import { GoogleConversionConfig } from '@/app/dashboard/integrations/_components/GoogleConversionConfig';

// Contas do Google e a TAG TrueTrack (antes em TagUpfiy.tsx, aba "Contas do Google").
type ContaAcao = {
  id: number; customerId: string; conta: string; nome: string; email: string | null; ativa: boolean; suspensa: boolean; temAcaoDeConversao: boolean; gasto30d: number;
  produtosLigados: string[]; enviadas30d: number; ultimoEnvio: string | null;
};

const haQuanto = (iso: string | null) => {
  if (!iso) return '';
  const min = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  return min < 60 ? 'há ' + min + ' min' : min < 1440 ? 'há ' + Math.round(min / 60) + ' h' : 'há ' + Math.round(min / 1440) + ' d';
};

/** Os 4 passos de uma conta, na ordem: conectada → tem a TAG TrueTrack → ligada a um produto → enviando vendas. O primeiro que falta é o "próximo passo". */
function passosDaConta(c: ContaAcao) {
  const tag = c.temAcaoDeConversao, prod = c.produtosLigados.length > 0, envia = c.enviadas30d > 0;
  const proximo = !tag ? 'tag' : !prod ? 'produto' : !envia ? 'envio' : null;
  return { tag, prod, envia, proximo };
}

function Passo({ ok, bloqueado, rotulo, detalhe }: { ok: boolean; bloqueado?: boolean; rotulo: string; detalhe?: string }) {
  return (
    <span className={cn('inline-flex items-center gap-1.5 text-[11px] px-2 py-1 rounded-md whitespace-nowrap', ok ? 'bg-emerald-500/12 text-emerald-300' : bloqueado ? 'bg-white/5 text-zinc-500' : 'bg-amber-500/15 text-amber-300')}>
      <span>{ok ? '✓' : bloqueado ? '–' : '✗'}</span>{rotulo}{detalhe ? <span className="opacity-70"> · {detalhe}</span> : null}
    </span>
  );
}

// A grade "Ligar contas a produtos" mora num bloco recolhido (id abaixo): abre o bloco antes de rolar até ele.
export const ID_LIGAR_A_PRODUTOS = 'ligar-contas-a-produtos';
const abrirGrade = () => { const d = document.getElementById(ID_LIGAR_A_PRODUTOS); if (d instanceof HTMLDetailsElement) d.open = true; };

/** Uma linha por conta do Google, com os 4 passos e só o botão do próximo passo que falta. Abre a configuração da ação só ao clicar. */
export function AcoesDeConversao() {
  const [contas, setContas] = useState<ContaAcao[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [aberta, setAberta] = useState<string | null>(null);
  const load = useCallback(() => { fetchAuthJson<{ contas: ContaAcao[] }>('/api/geral/contas').then((d) => setContas(d.contas)).catch((e) => setErro(String(e?.message || e))); }, []);
  useEffect(() => { load(); }, [load]);

  // Criar a TAG direto na conta, sem precisar de produto: é só a ação de conversão no Google. Ligar a um produto vem depois.
  const [criandoTag, setCriandoTag] = useState<Record<string, 'confirmar' | 'criando'>>({});
  const [resTag, setResTag] = useState<Record<string, { ok: boolean; t: string }>>({});
  const criarTagDaConta = async (c: ContaAcao) => {
    const k = c.customerId;
    if (criandoTag[k] !== 'confirmar') { setCriandoTag((v) => ({ ...v, [k]: 'confirmar' })); return; }
    setCriandoTag((v) => ({ ...v, [k]: 'criando' }));
    try {
      const r = await fetchAuthJson<{ name?: string; reaproveitada?: boolean; primary?: boolean; motivo?: string; termos?: boolean | null }>('/api/google-ads/conversion-actions', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ accountId: c.id, action: 'create' }),
      });
      const m = (r as { meta?: { ok: boolean; criada: boolean; nome: string; erro?: string } }).meta;
      const txtMeta = m && !m.ok ? ` Não consegui criar a meta personalizada: ${m.erro}.` : '';
      const aviso = txtMeta + (r.termos === false ? ' Atenção: esta conta ainda não aceitou os termos de dados do cliente (no Google Ads: Metas → Conversões → Configurações). Sem isso a venda vai só pelo clique, sem e-mail e telefone.' : '');
      setResTag((v) => ({ ...v, [k]: { ok: true, t: `${r.motivo || `Tag nativa “${r.name || ''}” pronta.`}${aviso} Próximo passo: ligar a conta a um produto.` } }));
      load();
    } catch (e) {
      setResTag((v) => ({ ...v, [k]: { ok: false, t: String((e as Error)?.message || e) } }));
    } finally {
      setCriandoTag((v) => { const n = { ...v }; delete n[k]; return n; });
    }
  };
  const vivas = (contas || []).filter((c) => c.ativa && !c.suspensa);
  const ordem = { tag: 0, produto: 1, envio: 2 } as Record<string, number>;
  const ordenadas = [...vivas].sort((a, b) => (ordem[passosDaConta(a).proximo ?? ''] ?? 9) - (ordem[passosDaConta(b).proximo ?? ''] ?? 9) || b.gasto30d - a.gasto30d);
  const semTag = vivas.filter((c) => !c.temAcaoDeConversao).length;
  const semProduto = vivas.filter((c) => c.temAcaoDeConversao && !c.produtosLigados.length).length;
  const completas = vivas.filter((c) => passosDaConta(c).proximo === null).length;
  return (
    <div className={cn(card, 'space-y-3')}>
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-0 flex-1">
          <h3 className="text-sm font-semibold text-zinc-50">Contas e a TAG TrueTrack</h3>
          <p className="text-xs text-zinc-400 mt-0.5">
            Para o Google otimizar pelas suas vendas, cada conta precisa dos 4 passos: conectada, com a TAG, ligada a um produto e enviando vendas.{' '}
            {contas ? <b className="text-zinc-200">{completas} completa(s) · {semTag} sem TAG · {semProduto} sem produto</b> : 'Lendo…'}
          </p>
        </div>
        <button type="button" onClick={load} title="Reler" aria-label="Reler as contas" className="p-2 rounded-lg border border-white/10 text-zinc-400 hover:text-white hover:border-white/25 cursor-pointer"><RefreshCw className="w-4 h-4" /></button>
      </div>
      <ComoECriada aberto={false} />
      {erro && <p className="text-xs text-red-400">{erro}</p>}
      <ul className="divide-y divide-white/[0.06] rounded-lg border border-white/8 overflow-hidden">
        {ordenadas.map((c) => {
          const p = passosDaConta(c);
          return (
            <li key={c.customerId} className="bg-[#1E263B]">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3">
                <button type="button" onClick={() => setAberta(aberta === c.customerId ? null : c.customerId)} aria-expanded={aberta === c.customerId} className="flex items-center gap-3 text-left min-w-0 basis-[200px] flex-1 cursor-pointer">
                  <GoogleIcon className="w-5 h-5 shrink-0" />
                  <span className="min-w-0">
                    <span className="block text-[13.5px] font-medium text-zinc-100 truncate">{c.nome}</span>
                    <span className="block text-[11.5px] text-zinc-500 truncate">{c.conta}{c.email ? ' · ' + c.email : ''}</span>
                  </span>
                </button>
                <div className="flex flex-wrap items-center gap-1.5">
                  <Passo ok rotulo="Conectada" />
                  <Passo ok={p.tag} rotulo="TAG TrueTrack" />
                  <Passo ok={p.prod} bloqueado={!p.tag} rotulo={p.prod ? 'Produto' : 'Sem produto'} detalhe={p.prod ? c.produtosLigados.slice(0, 2).join(', ') + (c.produtosLigados.length > 2 ? ' +' + (c.produtosLigados.length - 2) : '') : undefined} />
                  <Passo ok={p.envia} bloqueado={!p.tag || !p.prod} rotulo={p.envia ? 'Enviando vendas' : 'Sem envio'} detalhe={p.envia ? c.enviadas30d + ' · última ' + haQuanto(c.ultimoEnvio) : undefined} />
                </div>
                <div className="w-full sm:w-auto sm:min-w-[170px] flex justify-end">
                  {p.proximo === 'tag' && (
                    <span className="flex items-center gap-2">
                      <button type="button" onClick={() => criarTagDaConta(c)} disabled={criandoTag[c.customerId] === 'criando'}
                        className="text-[11px] px-2.5 py-1.5 rounded-md border border-[#E4E6EB]/40 text-[#E4E6EB] hover:bg-[#E4E6EB]/10 whitespace-nowrap cursor-pointer disabled:opacity-50">
                        {criandoTag[c.customerId] === 'criando' ? 'Criando…' : criandoTag[c.customerId] === 'confirmar' ? 'Confirmar: criar agora' : 'Criar tag nativa + META COMPRA'}
                      </button>
                      {criandoTag[c.customerId] === 'confirmar' && <button type="button" onClick={() => setCriandoTag((v) => { const n = { ...v }; delete n[c.customerId]; return n; })} className="text-[11px] text-zinc-400 hover:text-white cursor-pointer">cancelar</button>}
                    </span>
                  )}
                  {p.proximo === 'produto' && <a href={'#' + ID_LIGAR_A_PRODUTOS} onClick={abrirGrade} title="Escolha o produto na linha da conta, no bloco Ligar contas a produtos" className="text-[11px] px-2.5 py-1.5 rounded-md border border-amber-400/40 text-amber-300 hover:bg-amber-500/10 whitespace-nowrap">Próximo: ligar a um produto</a>}
                  {p.proximo === 'envio' && <span className="text-[11px] text-zinc-400 text-right">Aguardando a primeira venda enviada</span>}
                  {p.proximo === null && <span className="text-[11px] text-emerald-300">Tudo certo</span>}
                </div>
              </div>
              {criandoTag[c.customerId] === 'confirmar' && (
                <p className="px-4 pb-3 text-[11.5px] text-zinc-400">Vai criar (ou reaproveitar) no Google Ads desta conta a tag nativa de compra <b className="text-zinc-200">PFxxx - AUTO</b> e a meta personalizada <b className="text-zinc-200">META COMPRA</b> só com ela. As campanhas ativas passam a usar essa meta e as metas padrão de compra da conta são desmarcadas. A TAG TrueTrack não é mais criada.</p>
              )}
              {resTag[c.customerId] && <p className={cn('px-4 pb-3 text-[11.5px]', resTag[c.customerId].ok ? 'text-emerald-300' : 'text-red-300')}>{resTag[c.customerId].t}</p>}
              {aberta === c.customerId && <div className="px-4 pb-4"><GoogleConversionConfig accountId={String(c.id)} semCriar /></div>}
            </li>
          );
        })}
        {contas && ordenadas.length === 0 && <li className="px-4 py-5 text-sm text-zinc-500">Nenhuma conta ativa conectada.</li>}
      </ul>
      <p className="text-[11px] text-zinc-500">Contas suspensas não aparecem: não rodam anúncio. &quot;Enviando vendas&quot; conta as vendas realmente enviadas ao Google nos últimos 30 dias.</p>
    </div>
  );
}
