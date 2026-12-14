'use client';

import { useEffect, useState } from 'react';
import { Info, Lock } from 'lucide-react';
import { fetchAuthJson } from '@/lib/auth';
import { card, inp, post, btnContorno } from '@/lib/ui';
import { LogoMark } from '@/components/ui/Logo';
import { textoAviso, type ConfigProduto, type ValorAviso } from '@/lib/produto-config';
import type { ItemAgenda, PadraoRelatorio } from '@/lib/agenda-vigia';

// Tela Notificações no padrão UTMify (2 cartões). "Notificações de Venda" grava na config do produto
// (PROD_CFG:<produto>, rota /api/products/config) — é o que /api/vendas/novas + AvisoDeVenda leem.
// "Notificações de Relatório" mostra o que o vigia do servidor manda de verdade (só leitura).

type Notif = ConfigProduto['notificacoes'];

function Campo({ titulo, ajuda, valor, opcoes, onChange }: { titulo: string; ajuda: string; valor: string; opcoes: [string, string][]; onChange: (v: string) => void }) {
  return (
    <label className="block space-y-1.5">
      <span className="flex items-center gap-1 text-xs text-[#D0D2D6]">{titulo} <span title={ajuda} aria-label={ajuda}><Info className="w-3.5 h-3.5 text-zinc-400" /></span></span>
      <select value={valor} onChange={(e) => onChange(e.target.value)} className={`${inp} w-full cursor-pointer`}>
        {opcoes.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
      </select>
    </label>
  );
}

const HAB: [string, string][] = [['0', 'Desabilitado'], ['1', 'Habilitado']];
const MOSTRA: [string, string][] = [['0', 'Esconder'], ['1', 'Mostrar']];
const b = (v: boolean) => (v ? '1' : '0');

function Previa({ titulo, corpo }: { titulo: string; corpo?: string }) {
  return (
    <div className="flex items-start gap-3 rounded-[12px] bg-[#161D31] p-3 max-w-[320px]">
      <span className="shrink-0 rounded-md bg-black p-1"><LogoMark size={22} /></span>
      <div className="min-w-0 text-xs">
        <p className="font-semibold text-zinc-100 break-words">{titulo}</p>
        {corpo && <p className="text-zinc-300 break-words">{corpo}</p>}
      </div>
    </div>
  );
}

/** Cartão "Notificações de Venda". Controlado: quem usa carrega e salva a config. */
export function CartaoVenda({ n, rotulo, nomeProduto, painel, onChange, topo }: {
  n: Notif; rotulo: string; nomeProduto: string; painel: boolean; onChange: (parte: Partial<Notif>) => void; topo?: React.ReactNode;
}) {
  const ligado = n.aprovadas || n.pendentes;
  // Prévia com o texto REAL do aviso (mesma função da rota); valor e campanha são de exemplo.
  const linha = textoAviso(n, { evento: n.aprovadas ? 'Venda aprovada!' : 'Pix gerado', dashboard: rotulo, produto: nomeProduto, valor: 'R$ 84,90', campanha: 'nome-da-campanha' });
  const [titulo, ...resto] = linha.split(' | ');
  const cab = resto.length && n.produto ? `${titulo} | ${resto.shift()}` : titulo;
  return (
    <div className={`${card} !p-0`}>
      <h2 className="px-5 py-4 border-b border-white/8 text-base font-medium text-[#D0D2D6]">Notificações de Venda</h2>
      <div className="p-5 space-y-4">
        {topo}
        <p className="text-sm text-[#B4B7BD]">Seja notificado no app sempre que for realizada uma nova venda:</p>
        <p className="text-sm font-semibold text-[#D0D2D6]">Opções</p>
        <Campo titulo="Enviar vendas pendentes" ajuda="Pix gerado e cartão recusado (ainda não pagos)." valor={b(n.pendentes)} opcoes={HAB} onChange={(v) => onChange({ pendentes: v === '1' })} />
        <Campo titulo="Enviar vendas aprovadas" ajuda="Venda paga e aprovada." valor={b(n.aprovadas)} opcoes={HAB} onChange={(v) => onChange({ aprovadas: v === '1' })} />
        <Campo titulo="Valor da venda" ajuda="Comissão = o que sobra para você depois da taxa da plataforma. Total = valor cheio pago pelo cliente. Líquido = comissão menos imposto, taxa extra e custo do produto (Taxas do dashboard)."
          valor={n.valor_tipo} opcoes={[['comissao', 'Comissão'], ['total', 'Total'], ['liquido', 'Líquido'], ['esconder', 'Esconder']]}
          onChange={(v) => onChange({ valor_tipo: v as ValorAviso, valor: v !== 'esconder' })} />
        <Campo titulo="Nome do produto" ajuda="O nome do produto como chega da plataforma de pagamento." valor={b(n.nome_produto)} opcoes={MOSTRA} onChange={(v) => onChange({ nome_produto: v === '1' })} />
        <Campo titulo="Valor de utm_campaign" ajuda="A campanha que trouxe a venda (utm_campaign)." valor={b(n.campanha)} opcoes={MOSTRA} onChange={(v) => onChange({ campanha: v === '1' })} />
        <Campo titulo="Nome do dashboard" ajuda="O nome do dashboard (produto) no TrueTrack." valor={b(n.produto)} opcoes={MOSTRA} onChange={(v) => onChange({ produto: v === '1' })} />
        <div className="pt-2 space-y-2">
          <p className="text-sm font-semibold text-[#D0D2D6]">Prévia de Notificação</p>
          {ligado
            ? <Previa titulo={cab} corpo={resto.join(' · ') || undefined} />
            : <p className="text-sm text-[#B4B7BD]">Prévia indisponível.<br />Habilite o envio de vendas pendentes e/ou aprovadas para visualizar a prévia.</p>}
          {!painel && <p className="text-[11px] text-amber-300">O aviso no painel deste produto está desligado (Para onde vão os avisos). Nada aparece até ligar.</p>}
          <p className="text-[11px] text-zinc-500">Aparece no canto do painel aberto, com som. A notificação no celular (push) e o WhatsApp de venda ainda não leem estas opções.</p>
        </div>
      </div>
    </div>
  );
}

const PADROES: { id: PadraoRelatorio; titulo: string; previa: [string, string] }[] = [
  { id: 'lucro', titulo: 'Status de Lucro', previa: ['🎉 Fechando o dia — no lucro!', '💰 Vendas: 12 · R$ 1.020,00 · Gasto R$ 780,00 · Lucro R$ 240,00 · ROAS 1.31x'] },
  { id: 'resumo', titulo: 'Resumo Detalhado', previa: ['Resumo de ontem / Relatório do produto', 'Vendas, faturamento e gasto do dia anterior; picos de venda, melhores horários e melhor momento de escalar.'] },
  { id: 'criativos', titulo: 'Notificações Criativas', previa: ['🏆 Criativos que mais vendem hoje', '1. Criativo A · 5 vendas · ROAS 2.1 · link do YouTube'] },
];

/** Cartão "Notificações de Relatório": estado REAL do vigia (servidor, WhatsApp). Só leitura. */
export function CartaoRelatorio() {
  const [agenda, setAgenda] = useState<ItemAgenda[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [ver, setVer] = useState<PadraoRelatorio>('lucro');
  useEffect(() => {
    fetchAuthJson<{ agenda: ItemAgenda[] }>('/api/notificacoes/relatorios').then((r) => setAgenda(r.agenda)).catch((e) => setErro(String(e?.message || e)));
  }, []);
  const horas = agenda ? [...new Set(agenda.map((i) => i.hora))] : [];
  const p = PADROES.find((x) => x.id === ver)!;
  return (
    <div className={`${card} !p-0`}>
      <h2 className="px-5 py-4 border-b border-white/8 text-base font-medium text-[#D0D2D6]">Notificações de Relatório</h2>
      <div className="p-5 space-y-4">
        <p className="text-sm text-[#B4B7BD]">Relatórios que o vigia do servidor manda no WhatsApp hoje:</p>
        <p className="text-sm font-semibold text-[#D0D2D6]">Horários</p>
        {erro && <p className="text-xs text-red-400">Não consegui ler os horários: {erro}</p>}
        {!agenda && !erro && <p className="text-xs text-zinc-500">Carregando…</p>}
        <div className="space-y-2">
          {horas.map((h) => (
            <div key={h} className="flex items-start gap-3 text-sm">
              <span className="w-28 shrink-0 text-[#B4B7BD]">Notificação das {String(h).padStart(2, '0')}:00</span>
              <div className="flex-1 space-y-0.5">
                {agenda!.filter((i) => i.hora === h).map((i, k) => (
                  <p key={k} className="text-xs text-zinc-300">{i.titulo} <span className="text-zinc-500">· {i.onde}</span></p>
                ))}
              </div>
              <span title="Configurado no servidor" aria-label="Configurado no servidor"><Lock className="w-3.5 h-3.5 text-zinc-500 mt-0.5" /></span>
            </div>
          ))}
        </div>
        <p className="text-sm font-semibold text-[#D0D2D6]">Padrão de Notificação</p>
        <div className="space-y-2">
          {PADROES.map((x) => {
            const qtd = agenda?.filter((i) => i.padrao === x.id).length ?? 0;
            return (
              <button key={x.id} onClick={() => setVer(x.id)} aria-pressed={ver === x.id}
                className={`w-full text-left rounded-[5px] border px-3.5 py-2.5 text-sm cursor-pointer ${ver === x.id ? 'border-[#005AE3] text-[#005AE3] bg-[#005AE3]/5' : 'border-[#404656] text-[#D0D2D6]'}`}>
                {x.titulo} <span className="text-[11px] text-zinc-500">· {qtd ? `ligado (${qtd}x por dia)` : 'desligado'}</span>
              </button>
            );
          })}
        </div>
        <p className="text-[11px] text-zinc-500">No servidor os três padrões rodam juntos. Clicar aqui só troca a prévia.</p>
        <div className="space-y-2">
          <p className="text-sm font-semibold text-[#D0D2D6]">Prévia de Notificação</p>
          <Previa titulo={p.previa[0]} corpo={p.previa[1]} />
          <p className="text-[11px] text-zinc-500">Exemplo do formato. Mudar horários ou desligar um padrão é feito no servidor, com o seu OK.</p>
        </div>
      </div>
    </div>
  );
}

type ProdutoLista = { name: string; label?: string; hidden?: boolean };
const lerCfg = (produto: string) => fetchAuthJson<{ config: ConfigProduto }>(`/api/products/config?product_id=${encodeURIComponent(produto)}`).then((r) => r.config);
const CAMPOS_VENDA = ['pendentes', 'aprovadas', 'valor', 'valor_tipo', 'produto', 'nome_produto', 'campanha'] as const;

/** Dash geral: as opções de venda são POR PRODUTO (cada um tem a sua config). Escolhe o produto e, se quiser, aplica a todos. */
export function NotificacoesGeral() {
  const [produtos, setProdutos] = useState<ProdutoLista[]>([]);
  const [sel, setSel] = useState('');
  const [cfg, setCfg] = useState<ConfigProduto | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const [ocupado, setOcupado] = useState(false);

  useEffect(() => {
    fetchAuthJson<{ products: ProdutoLista[] }>('/api/products').then((r) => {
      const vis = (r.products || []).filter((p) => !p.hidden);
      setProdutos(vis); if (vis[0]) setSel(vis[0].name);
    }).catch((e) => setMsg({ ok: false, t: String(e?.message || e) }));
  }, []);
  useEffect(() => { if (sel) { setCfg(null); lerCfg(sel).then(setCfg).catch((e) => setMsg({ ok: false, t: String(e?.message || e) })); } }, [sel]);

  const salvar = async (parte: Partial<Notif>) => {
    if (!cfg) return;
    const novo = { ...cfg, notificacoes: { ...cfg.notificacoes, ...parte } };
    setCfg(novo); setMsg(null);
    const r = await post('/api/products/config', { product: sel, config: novo });
    setMsg(r.ok ? { ok: true, t: 'Salvo neste produto.' } : { ok: false, t: 'Não consegui salvar. Tente de novo.' });
  };

  const aplicarTodos = async () => {
    if (!cfg || !window.confirm(`Aplicar estas opções de aviso de venda aos ${produtos.length} produtos? As outras configurações de cada produto não mudam.`)) return;
    setOcupado(true); setMsg(null);
    const escolha = Object.fromEntries(CAMPOS_VENDA.map((k) => [k, cfg.notificacoes[k]]));
    let falhas = 0;
    for (const p of produtos) { // um por vez: cada POST também regrava o mapa de webhooks
      try {
        const atual = p.name === sel ? cfg : await lerCfg(p.name);
        const r = await post('/api/products/config', { product: p.name, config: { ...atual, notificacoes: { ...atual.notificacoes, ...escolha } } });
        if (!r.ok) falhas++;
      } catch { falhas++; }
    }
    setOcupado(false);
    setMsg(falhas ? { ok: false, t: `${falhas} produto(s) não salvaram. Tente de novo.` } : { ok: true, t: `Aplicado a ${produtos.length} produtos.` });
  };

  const rotulo = produtos.find((p) => p.name === sel)?.label || sel;
  const topo = (
    <div className="space-y-2">
      <label className="block space-y-1.5">
        <span className="text-xs text-[#D0D2D6]">Produto (cada dashboard tem as suas opções)</span>
        <select value={sel} onChange={(e) => setSel(e.target.value)} className={`${inp} w-full cursor-pointer`}>
          {produtos.map((p) => <option key={p.name} value={p.name}>{p.label || p.name}</option>)}
        </select>
      </label>
      <button onClick={aplicarTodos} disabled={!cfg || ocupado} className={`${btnContorno} !h-8 !px-3 !text-xs`}>{ocupado ? 'Aplicando…' : 'Aplicar a todos os produtos'}</button>
      {msg && <p className={`text-[11px] ${msg.ok ? 'text-[#28C76F]' : 'text-red-400'}`}>{msg.t}</p>}
    </div>
  );
  return (
    <div className="grid gap-6 lg:grid-cols-2 items-start max-w-[920px]">
      {cfg
        ? <CartaoVenda n={cfg.notificacoes} rotulo={rotulo} nomeProduto={sel} painel={cfg.painel} onChange={salvar} topo={topo} />
        : <div className={`${card} text-sm text-zinc-400`}>{topo}<p className="mt-3">{msg && !msg.ok ? msg.t : 'Carregando…'}</p></div>}
      <CartaoRelatorio />
    </div>
  );
}
