'use client';

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ArrowLeft, ArrowRight, Check, CheckCircle2, Circle, Copy, Loader2, Plus, RefreshCw, X } from 'lucide-react';
import { fetchAuth, fetchAuthJson } from '@/lib/auth';
import { inp, post } from '@/lib/ui';
import { cn } from '@/lib/utils';
import { useProduct } from '@/contexts/ProductContext';
import { ContasGoogleDoProduto } from '@/components/dashboard/ContasGoogleDoProduto';
import { ChecklistDoProduto } from '@/components/dashboard/ChecklistDoProduto';
import { GerandoScript } from '@/components/dashboard/GerandoScript';
import { promptInstalacao, snippetBody, snippetHead } from '@/components/dashboard/IntegracoesDoProduto';

// "Criar TAG TrueTrack": um assistente isolado, numa janela só, em 6 passos — no lugar de cinco telas espalhadas.
//   1 Produto → 2 Pagamento (webhook) → 3 Google Ads (conta + conversão) → 4 Script (GTM/GA4) → 5 Verificar → 6 UTM e pronto
// Cada passo usa as MESMAS ações que já existem no painel (nada novo no backend); a janela só põe em ordem.

const PASSOS = ['Produto', 'Pagamento', 'Google Ads', 'Script', 'Verificar', 'UTM e pronto'] as const;
const ETAPAS: [string, string][] = [['front', 'Produto principal (tem dashboard próprio)'], ['order_bump', 'Order bump'], ['upsell', 'Upsell'], ['downsell', 'Downsell']];
const NOME: Record<string, string> = { kirvano: 'Kirvano', kiwify: 'Kiwify', hotmart: 'Hotmart', monetizze: 'Monetizze', braip: 'Braip', eduzz: 'Eduzz', perfectpay: 'PerfectPay', centerpag: 'CenterPag', cartpanda: 'CartPanda', ticto: 'Ticto', greenn: 'Greenn', lastlink: 'Lastlink', pepper: 'Pepper', payt: 'Payt', appmax: 'Appmax', yampi: 'Yampi', doppus: 'Doppus', mercadopago: 'Mercado Pago', pagseguro: 'PagSeguro', stripe: 'Stripe', whop: 'Whop' };
const nomeDe = (p: string) => NOME[p] || p;
const separar = (s: string) => s.split(/[\n,;]+/).map((t) => t.trim()).filter(Boolean);

type Webhook = { id: string; plataforma: string; nome: string; criadoEm: string; chave?: string };
type Cfg = {
  config: { webhook?: boolean; webhooks: Webhook[] } & Record<string, unknown>;
  urls: { plataforma: string; url: string; avisos30d: number; ultimo: string | null }[];
  identificadores: { id: number; token: string }[];
  gtm: { gtm: string; ga4: string } | null;
  utmGoogle: string;
  dominios: string[];
};
type Pixel = { status: string; eventos: { evento: string; n7d: number }[] };
type Previa = { contas: { customerId: string; nome: string; criarAcao: boolean; acaoAtual: string | null; etiquetar: boolean; campanhas: { id: string }[]; erro?: string; regra?: 'existente' | 'principal' | 'secundaria'; regraMotivo?: string }[] };
type Linha = { t: string; estado: 'fazendo' | 'ok' | 'erro' };

async function copiar(t: string): Promise<boolean> {
  try { await navigator.clipboard.writeText(t); return true; } catch { /* tenta o jeito antigo */ }
  try {
    const ta = document.createElement('textarea'); ta.value = t; ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select(); const ok = document.execCommand('copy'); document.body.removeChild(ta); return ok;
  } catch { return false; }
}
function BotaoCopiar({ texto, rotulo = 'Copiar' }: { texto: string; rotulo?: string }) {
  const [ok, setOk] = useState(false);
  return (
    <button onClick={async () => { setOk(await copiar(texto)); setTimeout(() => setOk(false), 1600); }}
      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#005AE3] text-white text-xs font-semibold hover:bg-[#FF2B2B] cursor-pointer whitespace-nowrap">
      <Copy className="w-3.5 h-3.5" /> {ok ? 'Copiado' : rotulo}
    </button>
  );
}
const Titulo = ({ t, sub }: { t: string; sub?: string }) => (
  <div className="mb-4"><h3 className="text-lg font-semibold text-zinc-50">{t}</h3>{sub && <p className="text-sm text-zinc-400 mt-1 leading-relaxed">{sub}</p>}</div>
);
const rot = (t: string) => <span className="text-[11px] uppercase tracking-wide text-zinc-500">{t}</span>;

/** Como a ação de conversão da TAG TrueTrack é criada no Google Ads — à vista pro gestor, com o porquê de cada escolha. */
export function ComoECriada({ aberto = true }: { aberto?: boolean } = {}) {
  const linhas: [string, string, string][] = [
    ['Nome', 'TAG TrueTrack - Compra', 'Contas antigas com “TAG UPFIY - Compra” ou “Tracking CRM - Compra” contam como a mesma ação; nada é renomeado no Google.'],
    ['Tipo', 'Importação de cliques', 'A venda volta ao Google pelo servidor (webhook), não por uma tag no site.'],
    ['Categoria', 'Compra', 'O Google entende como venda e otimiza por valor.'],
    ['Contagem', 'Todas as conversões', 'Cada pedido conta (produto, bump, upsell) com o seu valor. Com “uma por clique” só a primeira contava.'],
    ['Janela de clique', '90 dias', 'O máximo do Google: cobre Pix e compra que demora.'],
    ['Valor', 'O valor real de cada venda, em real', 'Nada de valor fixo; produtos em euro e dólar já entram convertidos.'],
    ['Atribuição', 'Último clique', 'O mesmo critério do painel: a venda vai para a campanha do último clique, então o número do Google e o seu se explicam. O modo baseado em dados dá pra ligar depois, no Google Ads, quando a conta tiver volume.'],
    ['Dados do cliente', 'E-mail e telefone em hash, junto com o clique', 'O Google usa pra casar a venda quando o clique não vem. Exige aceitar os termos de dados do cliente no Google Ads — só você pode aceitar, o passo Verificar avisa se faltar.'],
    ['Principal ou secundária', 'Depende da conta', 'Principal se a conta não tem outra ação de compra principal (o Google passa a otimizar por ela). Se já tem, nasce secundária, pra não contar a venda em dobro.'],
  ];
  return (
    <details open={aberto} className="rounded-lg border border-white/10 bg-[#1E263B]">
      <summary className="cursor-pointer select-none px-4 py-2.5 text-xs font-medium text-zinc-200">Como a TAG TrueTrack é criada no Google Ads</summary>
      <dl className="divide-y divide-white/[0.06] border-t border-white/[0.06]">
        {linhas.map(([k, v, why]) => (
          <div key={k} className="grid gap-x-4 gap-y-0.5 px-4 py-2 sm:grid-cols-[150px_minmax(0,1fr)]">
            <dt className="text-[11.5px] text-zinc-500">{k}</dt>
            <dd className="text-[12.5px] text-zinc-200"><b className="font-medium text-zinc-50">{v}</b><span className="block text-[11.5px] text-zinc-500 mt-0.5">{why}</span></dd>
          </div>
        ))}
        <div className="px-4 py-2 text-[11.5px] text-zinc-500">Não mexe em: orçamento, lance, status de campanha e ações que já existem na conta.</div>
      </dl>
    </details>
  );
}

export function CriarTagWizard({ aberto, onFechar, produtoInicial }: { aberto: boolean; onFechar: () => void; produtoInicial?: string | null }) {
  const router = useRouter();
  const { products } = useProduct();
  const principais = useMemo(() => products.filter((p) => !p.short_label), [products]);
  const [passo, setPasso] = useState(0);
  const [produto, setProduto] = useState<string | null>(produtoInicial || null);

  // passo 1
  const [modo, setModo] = useState<'existente' | 'novo'>(produtoInicial ? 'existente' : 'novo');
  const [f, setF] = useState({ nome: '', etapa: 'front', checkout: '', dominios: '' });
  const [conflitos, setConflitos] = useState<{ token: string; motivo: string }[]>([]);
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);

  // dados do produto escolhido
  const [cfg, setCfg] = useState<Cfg | null>(null);
  const [pixel, setPixel] = useState<Pixel | null>(null);
  const lerCfg = useCallback(() => (produto ? fetchAuthJson<Cfg>(`/api/products/config?product_id=${encodeURIComponent(produto)}`).then(setCfg).catch((e) => setErro(String(e?.message || e))) : Promise.resolve()), [produto]);
  const lerPixel = useCallback(() => (produto ? fetchAuthJson<Pixel>(`/api/products/pixel?product_id=${encodeURIComponent(produto)}`).then(setPixel).catch(() => {}) : Promise.resolve()), [produto]);
  useEffect(() => { if (aberto && produto) { setCfg(null); void lerCfg(); void lerPixel(); } }, [aberto, produto, lerCfg, lerPixel]);
  // passo Verificar: relê sozinho a cada 6 s enquanto estiver nele (espera o primeiro evento chegar)
  useEffect(() => { if (!aberto || passo !== 4 || !produto) return; const t = setInterval(() => { void lerPixel(); }, 6000); return () => clearInterval(t); }, [aberto, passo, produto, lerPixel]);
  useEffect(() => { if (aberto) { setPasso(0); setErro(null); setProduto(produtoInicial || null); setModo(produtoInicial ? 'existente' : 'novo'); } }, [aberto, produtoInicial]);

  // passo 2
  const [plat, setPlat] = useState<string | null>(null);
  const [urlCriada, setUrlCriada] = useState<string | null>(null);
  // passo 4
  const [gerando, setGerando] = useState(false);
  // "Criar tudo" (passo 3): prévia -> confirmação -> execução em ordem
  const [fase, setFase] = useState<'parado' | 'lendo' | 'confirmar' | 'rodando' | 'fim'>('parado');
  const [previa, setPrevia] = useState<Previa | null>(null);
  const [linhas, setLinhas] = useState<Linha[]>([]);
  const resolverGerar = useRef<((gerou: boolean) => void) | null>(null);
  // passo 6
  const [aplicando, setAplicando] = useState(false);
  const [aplicado, setAplicado] = useState<string | null>(null);

  if (!aberto) return null;
  const fechar = () => { onFechar(); };

  const conferirIds = async () => {
    const tokens = [...separar(f.checkout), ...separar(f.dominios)];
    if (!tokens.length) { setConflitos([]); return; }
    try {
      const r = await fetchAuthJson<{ problemas: { token: string; motivo: string }[] }>('/api/products', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'check', tokens }) });
      setConflitos(r.problemas || []);
    } catch { /* a criação confere de novo */ }
  };
  const criarProduto = async () => {
    setErro(null); setOcupado(true);
    try {
      const tokens = [...separar(f.checkout), ...separar(f.dominios)];
      const r = await fetchAuth('/api/products', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'create', name: f.nome.trim(), kind: f.etapa, tokens }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error ? `${j.error}${j.problemas ? ': ' + j.problemas.map((p: { token: string; motivo: string }) => `${p.token} (${p.motivo})`).join(', ') : ''}` : 'Não consegui criar o produto.');
      setProduto(j.product?.key || f.nome.trim());
      setPasso(1);
    } catch (e) { setErro(String((e as Error)?.message || e)); } finally { setOcupado(false); }
  };

  const criarWebhook = async () => {
    if (!cfg || !plat || !produto) return;
    setErro(null); setOcupado(true);
    try {
      const w: Webhook = { id: `${plat}-${Date.now().toString(36)}`, plataforma: plat, nome: `${nomeDe(plat)} — ${produto}`, criadoEm: new Date().toISOString() };
      const r = await post('/api/products/config', { product: produto, config: { ...cfg.config, webhook: true, webhooks: [...cfg.config.webhooks, w] } });
      if (!r.ok) throw new Error('Não consegui criar o webhook.');
      const atual = await fetchAuthJson<Cfg>(`/api/products/config?product_id=${encodeURIComponent(produto)}`);
      setCfg(atual);
      const criado = atual.config.webhooks.find((x) => x.id === w.id);
      setUrlCriada(criado?.chave ? `${process.env.NEXT_PUBLIC_TRACKING_WORKER_URL || 'https://track.seudominio.com'}/webhook/${plat}/${criado.chave}` : atual.urls.find((u) => u.plataforma === plat)?.url || '');
    } catch (e) { setErro(String((e as Error)?.message || e)); } finally { setOcupado(false); }
  };

  const aplicarNasCampanhas = async () => {
    if (!produto) return;
    setAplicando(true); setErro(null);
    try {
      const r = await post('/api/products/configurar-google', { product: produto });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || 'Não consegui aplicar.');
      setAplicado('Modelo de UTM aplicado e contas configuradas.');
    } catch (e) { setErro(String((e as Error)?.message || e)); } finally { setAplicando(false); }
  };

  const abrirPrevia = async () => {
    if (!produto) return;
    setErro(null); setFase('lendo');
    try { await lerCfg(); setPrevia(await fetchAuthJson<Previa>(`/api/products/configurar-google?product_id=${encodeURIComponent(produto)}&previa=1`)); setFase('confirmar'); }
    catch (e) { setErro(String((e as Error)?.message || e)); setFase('parado'); }
  };
  const criarTudo = async () => {
    if (!produto) return;
    setFase('rodando'); setErro(null);
    const marca = (i: number, estado: Linha['estado'], t?: string) => setLinhas((l) => l.map((x, k) => (k === i ? { t: t ?? x.t, estado } : x)));
    const temScript = !!cfg?.gtm;
    setLinhas([{ t: temScript ? 'GA4 e Tag Manager: já existem' : 'Gerando GA4 e Tag Manager (1 a 3 minutos)…', estado: temScript ? 'ok' : 'fazendo' }, { t: 'Criando a ação de conversão e o modelo de UTM…', estado: temScript ? 'fazendo' : 'fazendo' }]);
    if (!temScript) {
      const gerou = await new Promise<boolean>((res) => { resolverGerar.current = res; setGerando(true); });
      marca(0, gerou ? 'ok' : 'erro', gerou ? 'GA4 e Tag Manager criados e publicados' : 'Não consegui gerar o script (veja o passo Script e tente de novo)');
    }
    try {
      const r = await post('/api/products/configurar-google', { product: produto });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || 'O Google recusou a configuração.');
      const res: { conta: string; acao?: string; utm?: number; etiqueta?: boolean; erro?: string }[] = j.resultados || [];
      const ruins = res.filter((x) => x.erro).length;
      setLinhas((l) => [...l.slice(0, 1), ...res.map((x) => ({ t: x.erro ? `${x.conta}: ${x.erro}` : `${x.conta}: ${[x.acao && `ação ${x.acao}`, x.utm ? `UTM em ${x.utm} campanha(s)` : '', x.etiqueta ? 'conta ligada ao produto' : ''].filter(Boolean).join(' · ') || 'já estava tudo certo'}`, estado: (x.erro ? 'erro' : 'ok') as Linha['estado'] })), ...(res.length === 0 ? [{ t: 'Nenhuma conta ligada a este produto: ligue uma conta abaixo e rode de novo.', estado: 'erro' as const }] : [])]);
      if (ruins === 0 && res.length > 0) void lerCfg();
    } catch (e) { setLinhas((l) => [...l.slice(0, 1), { t: String((e as Error)?.message || e), estado: 'erro' }]); }
    setFase('fim');
  };

  const podeAvancar = passo === 0 ? !!produto : true;
  const avancar = () => { setErro(null); if (passo < PASSOS.length - 1) setPasso(passo + 1); };
  const concluir = () => { fechar(); router.push(`/dashboard/geral/integracoes?produto=${encodeURIComponent(produto || '')}`); router.refresh(); };

  return (
    <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-3 sm:p-6" role="dialog" aria-modal="true" aria-label="Criar TAG TrueTrack">
      <div className="w-full max-w-4xl max-h-[94vh] flex flex-col rounded-2xl bg-[#161D31] border border-white/10 shadow-2xl">
        {/* barra de passos */}
        <div className="flex items-start gap-2 px-5 sm:px-8 pt-5 pb-4 border-b border-white/8">
          <ol className="flex-1 flex items-start">
            {PASSOS.map((p, i) => {
              const feito = i < passo, atual = i === passo;
              return (
                <li key={p} className="flex-1 flex flex-col items-center relative">
                  {i > 0 && <span className={cn('absolute top-4 right-1/2 w-full h-px', i <= passo ? 'bg-[#005AE3]/60' : 'bg-white/12')} aria-hidden />}
                  <button onClick={() => (feito || (i === 1 || produto) ? setPasso(i) : undefined)} disabled={!produto && i > 0}
                    className={cn('relative z-10 w-8 h-8 rounded-full border flex items-center justify-center text-xs font-semibold cursor-pointer disabled:cursor-not-allowed', feito ? 'bg-[#005AE3] border-[#005AE3] text-white' : atual ? 'bg-[#005AE3] border-[#005AE3] text-white ring-4 ring-[#005AE3]/20' : 'bg-[#161D31] border-white/20 text-zinc-500')}>
                    {feito ? <Check className="w-4 h-4" /> : i + 1}
                  </button>
                  <span className={cn('mt-1.5 text-[11.5px] text-center leading-tight', atual ? 'text-zinc-50 font-medium' : 'text-zinc-500')}>{p}</span>
                </li>
              );
            })}
          </ol>
          <button onClick={fechar} aria-label="Fechar" className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-white/5 cursor-pointer"><X className="w-5 h-5" /></button>
        </div>
        {produto && <div className="px-5 sm:px-8 py-2 bg-[#E4E6EB]/5 border-b border-[#E4E6EB]/15 text-xs text-zinc-300">Produto: <b className="text-zinc-50">{produto}</b></div>}

        {/* conteúdo */}
        <div className="flex-1 overflow-y-auto px-5 sm:px-8 py-6">
          {/* 1 — PRODUTO */}
          {passo === 0 && (
            <div className="max-w-2xl mx-auto">
              <Titulo t="Escolha o produto" sub="A TAG TrueTrack é ligada a um produto. Escolha um que já existe ou crie um novo." />
              <div className="grid grid-cols-2 gap-3 mb-5">
                {(['existente', 'novo'] as const).map((m) => (
                  <button key={m} onClick={() => { setModo(m); if (m === 'novo') setProduto(null); }}
                    className={cn('rounded-xl border p-4 text-left cursor-pointer transition-colors', modo === m ? 'border-[#E4E6EB]/60 bg-[#E4E6EB]/10' : 'border-white/10 hover:border-white/25 bg-[#283046]')}>
                    <span className="block text-sm font-medium text-zinc-100">{m === 'existente' ? 'Produto existente' : 'Criar produto novo'}</span>
                    <span className="block text-[11.5px] text-zinc-500 mt-0.5">{m === 'existente' ? 'Configurar o rastreamento de um produto já cadastrado' : 'Cadastrar agora, com os identificadores'}</span>
                  </button>
                ))}
              </div>
              {modo === 'existente' ? (
                <label className="block space-y-1">{rot('Produto')}
                  <select value={produto || ''} onChange={(e) => setProduto(e.target.value || null)} className={`${inp} w-full`}>
                    <option value="" className="bg-[#283046]">Selecione…</option>
                    {principais.map((p) => <option key={p.id} value={p.id} className="bg-[#283046]">{p.name}</option>)}
                  </select>
                </label>
              ) : (
                <div className="space-y-4">
                  <label className="block space-y-1">{rot('Nome do produto — igual ao da plataforma de pagamento')}
                    <input autoFocus value={f.nome} onChange={(e) => setF({ ...f, nome: e.target.value })} placeholder="ex.: Meu Produto" className={`${inp} w-full`} /></label>
                  <label className="block space-y-1">{rot('Tipo')}
                    <select value={f.etapa} onChange={(e) => setF({ ...f, etapa: e.target.value })} className={`${inp} w-full`}>{ETAPAS.map(([v, l]) => <option key={v} value={v} className="bg-[#283046]">{l}</option>)}</select></label>
                  <label className="block space-y-1">{rot('Código do checkout (um por linha)')}
                    <textarea value={f.checkout} onChange={(e) => setF({ ...f, checkout: e.target.value })} onBlur={conferirIds} rows={2} placeholder="00000000-0000-0000-0000-000000000000" className={`${inp} w-full font-mono text-xs`} /></label>
                  <label className="block space-y-1">{rot('Domínios das páginas de venda (um por linha)')}
                    <textarea value={f.dominios} onChange={(e) => setF({ ...f, dominios: e.target.value })} onBlur={conferirIds} rows={2} placeholder="minhapagina.com.br" className={`${inp} w-full font-mono text-xs`} /></label>
                  <p className="text-[11.5px] text-zinc-500">É por esses identificadores que o painel sabe de qual produto é cada venda e cada visita. O mesmo identificador não pode estar em dois produtos.</p>
                  {conflitos.length > 0 && <div className="text-xs text-amber-200 bg-amber-400/10 border border-amber-400/20 rounded-lg px-3 py-2">{conflitos.map((c) => <p key={c.token}><b>{c.token}</b>: {c.motivo}</p>)}</div>}
                  <button onClick={criarProduto} disabled={ocupado || f.nome.trim().length < 3}
                    className="px-4 py-2.5 rounded-lg bg-[#005AE3] text-white text-sm font-semibold cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed inline-flex items-center gap-2">
                    {ocupado ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />} Criar produto e continuar
                  </button>
                </div>
              )}
            </div>
          )}

          {/* 2 — PAGAMENTO */}
          {passo === 1 && (
            <div className="max-w-3xl mx-auto">
              <Titulo t="Conecte a plataforma de pagamento" sub="A plataforma avisa o painel a cada venda, Pix gerado e reembolso. É daqui que vêm faturamento, CPA e ROAS reais." />
              {!cfg ? <p className="text-sm text-zinc-500">Lendo…</p> : (
                <>
                  {cfg.config.webhooks.length > 0 && !urlCriada && (
                    <div className="mb-4 rounded-xl border border-white/10 bg-[#283046] p-4 space-y-1">
                      <p className="text-xs text-zinc-400">Webhooks já criados neste produto:</p>
                      {cfg.config.webhooks.map((w) => <p key={w.id} className="text-sm text-zinc-200">• {w.nome}</p>)}
                    </div>
                  )}
                  {!urlCriada && (
                    <>
                      <p className="text-xs text-zinc-400 mb-2">Escolha a plataforma onde o produto é vendido:</p>
                      <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
                        {cfg.urls.map((u) => (
                          <button key={u.plataforma} onClick={() => setPlat(u.plataforma)}
                            className={cn('rounded-xl border p-3 text-center text-[12.5px] cursor-pointer transition-colors', plat === u.plataforma ? 'border-[#E4E6EB]/60 bg-[#E4E6EB]/10 text-zinc-50' : 'border-white/10 hover:border-white/25 bg-[#283046] text-zinc-300')}>{nomeDe(u.plataforma)}</button>
                        ))}
                      </div>
                      <button onClick={criarWebhook} disabled={!plat || ocupado}
                        className="mt-4 px-4 py-2.5 rounded-lg bg-[#005AE3] text-white text-sm font-semibold cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed inline-flex items-center gap-2">
                        {ocupado && <Loader2 className="w-4 h-4 animate-spin" />} Criar webhook{plat ? ` da ${nomeDe(plat)}` : ''}
                      </button>
                    </>
                  )}
                  {urlCriada && plat && (
                    <div className="space-y-4">
                      <div className="rounded-xl border border-[#E4E6EB]/40 bg-[#E4E6EB]/5 p-4 space-y-2">
                        <p className="text-xs text-zinc-300">URL do webhook — cole na {nomeDe(plat)}:</p>
                        <div className="flex items-center gap-2"><code className="flex-1 text-[11.5px] text-zinc-100 bg-[#283046] border border-white/10 rounded-lg px-3 py-2 break-all select-all">{urlCriada}</code><BotaoCopiar texto={urlCriada} /></div>
                      </div>
                      <ol className="text-sm text-zinc-300 list-decimal pl-5 space-y-1.5">
                        <li>Na {nomeDe(plat)}: Integrações → Webhooks → adicionar.</li>
                        <li>Escolha o produto <b>{produto}</b> e marque <b>todos os eventos</b>.</li>
                        <li>Faça uma compra de teste. O passo <b>Verificar</b> mostra quando o aviso chegar.</li>
                      </ol>
                      <button onClick={() => { setUrlCriada(null); setPlat(null); }} className="text-xs text-zinc-400 hover:text-white cursor-pointer">criar outro webhook</button>
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          {/* 3 — GOOGLE ADS */}
          {passo === 2 && produto && (
            <div>
              <Titulo t="Conecte o Google Ads" sub="Conecte a conta, ligue ao produto e crie a TAG TrueTrack (a conversão que devolve cada venda ao Google). O botão “Configurar Google Ads desta oferta” faz isso em todas as contas de uma vez." />
              <div className="mb-5 rounded-xl border border-[#E4E6EB]/40 bg-[#E4E6EB]/5 p-5 space-y-3">
                <div><p className="text-sm font-semibold text-zinc-50">Criar tudo de uma vez</p>
                  <p className="text-xs text-zinc-400 mt-0.5">Gera o GA4 e o Tag Manager (se faltar), cria a ação de conversão nas contas ligadas a este produto e põe o modelo de UTM nas campanhas. Ligue as contas na lista abaixo antes.</p></div>
                <ComoECriada />
                {fase === 'parado' && <button onClick={abrirPrevia} className="px-5 py-2.5 rounded-lg bg-[#005AE3] text-white text-sm font-semibold hover:bg-[#FF2B2B] cursor-pointer">Criar TAG TrueTrack</button>}
                {fase === 'lendo' && <p className="text-sm text-zinc-400 flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin" /> Conferindo as contas no Google…</p>}
                {fase === 'confirmar' && previa && (
                  <div className="space-y-3">
                    <p className="text-xs font-medium text-zinc-200">Vai acontecer, se você confirmar:</p>
                    <ul className="text-[13px] text-zinc-300 space-y-2">
                      <li>• <b>Script:</b> {cfg?.gtm ? `GA4 e Tag Manager já existem (${cfg.gtm.gtm}), nada a criar.` : 'GA4 e Tag Manager serão criados e publicados (1 a 3 minutos).'}</li>
                      {previa.contas.length === 0 && <li className="text-amber-300">• Nenhuma conta do Google está ligada a este produto. Ligue uma abaixo e tente de novo (o script ainda pode ser criado).</li>}
                      {previa.contas.map((c) => (
                        <li key={c.customerId}>• <b>{c.nome}:</b> {c.erro ? <span className="text-red-300">não consegui ler ({c.erro})</span> : <>{c.criarAcao ? (c.regraMotivo || 'a ação será criada.') : 'já tem a ação configurada.'}{c.campanhas.length > 0 && ` ${c.campanhas.length} campanha(s) receberão o modelo de UTM.`}</>}</li>
                      ))}
                    </ul>
                    <p className="text-[11.5px] text-zinc-500">Não muda orçamento, lance nem status de campanha: só o modelo de UTM. Ações que já existem nas contas (de outras ferramentas) não são alteradas.</p>
                    <div className="flex gap-2"><button onClick={criarTudo} className="px-5 py-2.5 rounded-lg bg-[#005AE3] text-white text-sm font-semibold cursor-pointer">Confirmar e criar</button><button onClick={() => setFase('parado')} className="px-4 py-2.5 rounded-lg border border-white/15 text-sm text-zinc-300 hover:text-white cursor-pointer">Cancelar</button></div>
                  </div>
                )}
                {(fase === 'rodando' || fase === 'fim') && (
                  <div className="space-y-2">
                    {linhas.map((l, i) => (<p key={i} className={cn('text-[13px] flex items-start gap-2', l.estado === 'erro' ? 'text-red-300' : 'text-zinc-200')}>{l.estado === 'fazendo' ? <Loader2 className="w-4 h-4 animate-spin mt-0.5 shrink-0" /> : l.estado === 'ok' ? <CheckCircle2 className="w-4 h-4 text-[#28C76F] mt-0.5 shrink-0" /> : <Circle className="w-4 h-4 text-red-400 mt-0.5 shrink-0" />}<span>{l.t}</span></p>))}
                    {fase === 'fim' && (
                      <div className="mt-2 rounded-lg border border-white/10 bg-[#283046] p-3 space-y-2">
                        <p className="text-xs font-medium text-zinc-100">Falta você fazer (o Google e a plataforma de pagamento exigem que seja você):</p>
                        <ol className="text-xs text-zinc-300 list-decimal pl-5 space-y-1"><li>Colar o script na página de vendas (passo Script, botão “Copiar instruções”).</li><li>Colar o webhook na plataforma de pagamento (passo Pagamento).</li></ol>
                        <button onClick={() => setFase('parado')} className="text-xs text-zinc-400 hover:text-white cursor-pointer">rodar de novo</button>
                      </div>
                    )}
                  </div>
                )}
              </div>
              <Suspense fallback={null}><ContasGoogleDoProduto produto={produto} rotulo={produto} /></Suspense>
            </div>
          )}

          {gerando && passo !== 3 && produto && <GerandoScript produto={produto} onFechar={async (gerou) => { setGerando(false); await lerCfg(); resolverGerar.current?.(!!gerou); resolverGerar.current = null; }} />}

          {/* 4 — SCRIPT */}
          {passo === 3 && (
            <div className="max-w-3xl mx-auto">
              <Titulo t="Gere e instale o script" sub="Cria o GA4 e o GTM só deste produto (leva 1 a 3 minutos) e mostra o que colar na página de vendas." />
              {!cfg ? <p className="text-sm text-zinc-500">Lendo…</p> : !cfg.gtm ? (
                <div className="rounded-xl border border-amber-500/25 bg-amber-500/5 p-5 space-y-3">
                  <p className="text-sm text-amber-100">Este produto ainda não tem script.</p>
                  <button onClick={() => setGerando(true)} className="px-4 py-2.5 rounded-lg bg-[#005AE3] text-white text-sm font-semibold cursor-pointer">Gerar script deste produto</button>
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="rounded-xl border border-[#E4E6EB]/40 bg-[#E4E6EB]/5 p-4 flex items-center gap-3">
                    <CheckCircle2 className="w-5 h-5 text-[#28C76F] shrink-0" />
                    <p className="text-sm text-zinc-200">Script pronto: GTM <b>{cfg.gtm.gtm}</b> · GA4 <b>{cfg.gtm.ga4}</b></p>
                  </div>
                  <div className="rounded-xl border border-white/10 bg-[#283046] p-4 space-y-3">
                    <p className="text-sm font-medium text-zinc-100">Instalar na página</p>
                    <p className="text-xs text-zinc-400">Um bloco só, pronto pra colar no chat do Lovable ou mandar pro dev: os trechos, onde colocar e o que remover da página.</p>
                    <BotaoCopiar texto={promptInstalacao(cfg.gtm.gtm, cfg.gtm.ga4, produto || '')} rotulo="Copiar instruções completas" />
                    <details><summary className="text-xs text-zinc-400 hover:text-white cursor-pointer select-none">ver os trechos separados</summary>
                      <div className="mt-3 space-y-3">
                        <div><p className="text-[11px] text-zinc-500 mb-1">1 — no &lt;head&gt;, o mais alto possível</p><pre className="text-[10.5px] text-zinc-300 bg-black/30 rounded-lg p-3 overflow-x-auto">{snippetHead(cfg.gtm.gtm)}</pre></div>
                        <div><p className="text-[11px] text-zinc-500 mb-1">2 — logo depois de abrir o &lt;body&gt;</p><pre className="text-[10.5px] text-zinc-300 bg-black/30 rounded-lg p-3 overflow-x-auto">{snippetBody(cfg.gtm.gtm)}</pre></div>
                      </div>
                    </details>
                  </div>
                </div>
              )}
              {gerando && produto && <GerandoScript produto={produto} onFechar={async (gerou) => { setGerando(false); await lerCfg(); resolverGerar.current?.(!!gerou); resolverGerar.current = null; }} />}
            </div>
          )}

          {/* 5 — VERIFICAR */}
          {passo === 4 && produto && (
            <div className="max-w-3xl mx-auto space-y-4">
              <Titulo t="Verifique se está funcionando" sub="Abra a página do produto com ?utm_source=teste, clique no botão de compra e faça uma compra de teste. Esta tela se atualiza sozinha a cada 6 segundos." />
              <div className="rounded-xl border border-white/10 bg-[#283046] p-4 space-y-3">
                <div className="flex items-center gap-3">
                  {!pixel ? <Loader2 className="w-5 h-5 animate-spin text-zinc-500" /> : pixel.status === 'ativo' ? <CheckCircle2 className="w-5 h-5 text-[#28C76F]" /> : <Circle className="w-5 h-5 text-amber-400" />}
                  <p className="text-sm text-zinc-100">{!pixel ? 'Lendo…' : pixel.status === 'ativo' ? 'Recebendo visitas do script.' : pixel.status === 'parado' ? 'Sem visita há 24 horas.' : 'Nenhuma visita ainda — esperando o primeiro evento.'}</p>
                  <button onClick={() => { void lerPixel(); void lerCfg(); }} className="ml-auto p-2 rounded-lg border border-white/10 text-zinc-400 hover:text-white cursor-pointer" title="Reler agora"><RefreshCw className="w-4 h-4" /></button>
                </div>
                {pixel && pixel.eventos.length > 0 && (
                  <div className="flex flex-wrap gap-2">{pixel.eventos.map((e) => <span key={e.evento} className="text-[11.5px] px-2.5 py-1 rounded-md bg-white/5 text-zinc-300">{e.evento} <b className="text-zinc-50">{e.n7d}</b></span>)}</div>
                )}
                {cfg && <p className="text-xs text-zinc-400">Webhook: {cfg.urls.some((u) => u.avisos30d > 0) ? 'já chegou aviso de venda.' : 'ainda sem aviso — faça a compra de teste na plataforma.'}</p>}
              </div>
              <ChecklistDoProduto produtoFixo={produto} />
            </div>
          )}

          {/* 6 — UTM e pronto */}
          {passo === 5 && (
            <div className="max-w-3xl mx-auto space-y-4">
              <Titulo t="UTM e pronto" sub="O modelo de UTM diz de qual campanha, grupo e anúncio veio cada venda. Sem ele a venda entra como direto." />
              {!cfg ? <p className="text-sm text-zinc-500">Lendo…</p> : (
                <div className="rounded-xl border border-white/10 bg-[#283046] p-4 space-y-3">
                  <p className="text-xs text-zinc-400">Modelo de rastreamento das campanhas do Google Ads deste produto:</p>
                  <div className="flex items-center gap-2"><code className="flex-1 text-[11px] text-zinc-200 bg-black/30 rounded-lg px-3 py-2 break-all select-all">{cfg.utmGoogle}</code><BotaoCopiar texto={cfg.utmGoogle} /></div>
                  <div className="flex flex-wrap items-center gap-3 pt-1">
                    <button onClick={aplicarNasCampanhas} disabled={aplicando} className="px-4 py-2.5 rounded-lg border border-[#E4E6EB]/40 bg-[#E4E6EB]/10 text-[#E4E6EB] text-sm font-medium cursor-pointer disabled:opacity-50 inline-flex items-center gap-2">
                      {aplicando && <Loader2 className="w-4 h-4 animate-spin" />} Aplicar nas campanhas
                    </button>
                    {aplicado && <span className="text-xs text-emerald-300">{aplicado}</span>}
                  </div>
                  <p className="text-[11.5px] text-zinc-500">“Aplicar nas campanhas” põe o modelo nas campanhas do produto que estão sem ele e liga conta e produto. Não muda orçamento nem lance.</p>
                </div>
              )}
              <div className="rounded-xl border border-[#E4E6EB]/30 bg-[#E4E6EB]/5 p-5 text-center space-y-2">
                <p className="text-base font-semibold text-zinc-50">Bora vender</p>
                <p className="text-sm text-zinc-300">Ao concluir, você vê o estado de cada passo deste produto na TAG TrueTrack.</p>
                <button onClick={concluir} className="mt-1 px-5 py-2.5 rounded-lg bg-[#005AE3] text-white text-sm font-semibold cursor-pointer">Concluir</button>
              </div>
            </div>
          )}

          {erro && <p className="mt-4 text-sm text-red-400 max-w-3xl mx-auto">{erro}</p>}
        </div>

        {/* rodapé */}
        <div className="flex items-center justify-between px-5 sm:px-8 py-4 border-t border-white/8">
          <button onClick={() => passo > 0 && setPasso(passo - 1)} disabled={passo === 0}
            className="inline-flex items-center gap-1.5 text-sm px-4 py-2 rounded-lg border border-white/10 text-zinc-300 hover:text-white hover:border-white/25 cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed"><ArrowLeft className="w-4 h-4" /> Voltar</button>
          <span className="text-xs text-zinc-500">Passo {passo + 1} de {PASSOS.length}</span>
          {passo < PASSOS.length - 1
            ? <button onClick={avancar} disabled={!podeAvancar}
                className="inline-flex items-center gap-1.5 text-sm px-5 py-2 rounded-lg bg-[#005AE3] text-white font-semibold hover:bg-[#FF2B2B] cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed">Avançar <ArrowRight className="w-4 h-4" /></button>
            : <button onClick={concluir} className="inline-flex items-center gap-1.5 text-sm px-5 py-2 rounded-lg bg-[#005AE3] text-white font-semibold cursor-pointer">Concluir <Check className="w-4 h-4" /></button>}
        </div>
      </div>
    </div>
  );
}
