import Link from 'next/link';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import {
  ArrowRight, BarChart3, BellRing, Check, ChevronDown, CircleDollarSign, Languages,
  Megaphone, Network, Send, ShieldCheck, Timer, Wallet,
} from 'lucide-react';
import { Logo } from '@/components/ui/Logo';
import { Fluxos, Grafico, PainelDemo, TudoQueFaz } from '@/components/landing/Interativos';
import { SESSION_COOKIE } from '@/lib/session';

// Página pública da TrueTrack, no formato de página de produto. NÃO tem preço, plano nem cadastro aberto: o acesso é por convite.
// Tem que dizer o MESMO que a política de privacidade. As telas são desenhadas aqui mesmo, com DADOS DE EXEMPLO (marcados na página).
// Nada vem do banco. Quem já tem sessão vai direto para o painel (o painel confere a sessão de verdade; aqui só vemos se o cookie existe).
const EMAIL = 'admintruetrack@seudominio.com';

export const metadata = {
  title: 'TrueTrack · o lucro de verdade de cada campanha do Google Ads',
  description: 'A TrueTrack cruza o gasto do Google Ads com as vendas confirmadas, vigia as contas 24 horas e envia as conversões de volta ao Google.',
};

const CSS = `
@keyframes tt-sobe { from { opacity: 0; transform: translateY(18px) } to { opacity: 1; transform: none } }
@keyframes tt-flutua { 0%,100% { transform: translateY(0) } 50% { transform: translateY(-10px) } }
@keyframes tt-esteira { from { transform: translateX(0) } to { transform: translateX(-50%) } }
@keyframes tt-pulso { 0% { box-shadow: 0 0 0 0 rgba(52,211,153,.55) } 100% { box-shadow: 0 0 0 10px rgba(52,211,153,0) } }
@keyframes tt-brilho { 0%,100% { opacity: .55 } 50% { opacity: 1 } }
.tt-sobe { animation: tt-sobe .7s cubic-bezier(.2,.7,.2,1) both }
.tt-flutua { animation: tt-flutua 6s ease-in-out infinite }
.tt-esteira { animation: tt-esteira 32s linear infinite }
.tt-pulso { animation: tt-pulso 1.8s ease-out infinite }
.tt-brilho { animation: tt-brilho 5s ease-in-out infinite }
.tt-grade { background-image: linear-gradient(rgba(255,255,255,.045) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,.045) 1px, transparent 1px);
  background-size: 56px 56px; mask-image: radial-gradient(ellipse 70% 60% at 50% 0%, #000 30%, transparent 75%); -webkit-mask-image: radial-gradient(ellipse 70% 60% at 50% 0%, #000 30%, transparent 75%) }
.tt-destaque { background: linear-gradient(92deg, #FF3B3B 0%, #FF7A45 55%, #FFB36B 100%); -webkit-background-clip: text; background-clip: text; color: transparent }
.tt-borda { background: linear-gradient(#141A2C, #141A2C) padding-box, linear-gradient(140deg, rgba(255,90,70,.55), rgba(255,255,255,.08) 38%, rgba(255,255,255,.04)) border-box; border: 1px solid transparent }
.tt-tela { transform: perspective(2200px) rotateX(7deg); transform-origin: 50% 0 }
@media (max-width: 1023px) { .tt-tela { transform: none } }
@keyframes tt-troca { from { opacity: 0; transform: translateY(8px) } to { opacity: 1; transform: none } }
@keyframes tt-progresso { from { width: 0 } to { width: 100% } }
.tt-troca { animation: tt-troca .45s ease both }
.tt-progresso { animation: tt-progresso 4.2s linear both }
.tt-cartao { transition: transform .35s ease, box-shadow .35s ease }
.tt-cartao:hover { transform: translateY(-4px); box-shadow: 0 30px 80px -30px rgba(255,60,40,.55) }
@supports (animation-timeline: view()) {
  .tt-rola { animation: tt-sobe linear both; animation-timeline: view(); animation-range: entry 0% entry 55% }
}
@media (prefers-reduced-motion: reduce) { .tt-troca, .tt-progresso, .tt-rola { animation: none } .tt-cartao:hover { transform: none } }
@media (prefers-reduced-motion: reduce) { .tt-sobe, .tt-flutua, .tt-esteira, .tt-pulso, .tt-brilho { animation: none } }
`;

const selo = 'text-xs font-bold uppercase tracking-[0.2em] text-[#FF6A4D]';
const cartao = 'tt-borda rounded-3xl';
const botao = 'inline-flex items-center justify-center gap-2 rounded-full px-7 py-4 text-sm font-bold transition';
const botaoForte = `${botao} bg-gradient-to-b from-[#FF4433] to-[#004BC0] text-white shadow-[0_10px_40px_-8px_rgba(255,60,40,.7)] hover:brightness-110`;

// Exemplo do cartão "Todas as contas em uma tela" (constante de módulo cliente não pode ser lida aqui no servidor).
const CONTAS = [
  { nome: 'PF100', cor: 'bg-emerald-400', estado: 'Ativa' },
  { nome: 'PF100 › C1-PF100', cor: 'bg-emerald-400', estado: 'Ativa' },
  { nome: 'PF100 › C2-PF100', cor: 'bg-amber-400', estado: 'Pagamento pendente' },
  { nome: 'PF200', cor: 'bg-red-500', estado: 'Suspensa' },
];
const DUVIDAS = [
  ['Como a TrueTrack acessa uma conta de anúncios?', 'Pelo login do Google do dono da conta, na tela de permissão do próprio Google. Nunca pedimos nem guardamos a senha, e o acesso pode ser retirado a qualquer momento.'],
  ['De onde vem o número de vendas?', 'Da plataforma de pagamento, quando a compra é aprovada. Por isso o lucro do painel bate com o dinheiro que entrou, e não com a estimativa do Google.'],
  ['O que é enviado de volta ao Google Ads?', 'As compras aprovadas, como conversões off-line, com o identificador do clique. E-mail e telefone do comprador vão embaralhados (SHA-256). Reembolso e chargeback entram como ajuste.'],
  ['Os dados de uma conta são misturados com os de outra?', 'Não. Os dados de uma conta servem só para atender o dono daquela conta. Não são vendidos nem compartilhados com outro anunciante.'],
  ['Como consigo acesso?', 'Hoje o acesso é só por convite. Fale com a equipe pelo e-mail no fim da página.'],
];

function Balao({ cor, children }: { cor: string; children: React.ReactNode }) {
  return <div className={`rounded-2xl rounded-tl-md border p-4 text-[13px] leading-relaxed text-zinc-100 ${cor}`}>{children}</div>;
}

export default async function PaginaInicial() {
  if ((await cookies()).get(SESSION_COOKIE)?.value) redirect('/dashboard');
  const integracoes = ['Google Ads', 'Google Tag Manager', 'Google Analytics 4', 'Data Manager API', 'Plataformas de pagamento', 'WhatsApp', 'Cloudflare'];

  return (
    <div className="min-h-screen bg-[#0D1324] text-zinc-400 overflow-x-hidden selection:bg-[#004BC0] selection:text-white">
      <style dangerouslySetInnerHTML={{ __html: CSS }} />

      <header className="sticky top-0 z-30 px-4 pt-4">
        <div className="max-w-6xl mx-auto h-14 pl-5 pr-2 flex items-center justify-between gap-4 rounded-full border border-white/10 bg-[#0D1324]/70 backdrop-blur-xl">
          <Logo href="/" width={132} height={36} />
          <nav className="hidden md:flex items-center gap-8 text-sm">
            <a href="#recursos" className="hover:text-white transition-colors">Recursos</a>
            <a href="#fluxos" className="hover:text-white transition-colors">Fluxos</a>
            <a href="#tudo" className="hover:text-white transition-colors">O painel inteiro</a>
            <a href="#como-funciona" className="hover:text-white transition-colors">Como funciona</a>
            <a href="#seguranca" className="hover:text-white transition-colors">Segurança</a>
            <a href="#duvidas" className="hover:text-white transition-colors">Dúvidas</a>
          </nav>
          <Link href="/auth/login" className="inline-flex items-center gap-2 rounded-full bg-white px-5 py-2.5 text-sm font-bold text-black hover:bg-zinc-200 transition-colors">Entrar <ArrowRight className="w-4 h-4" /></Link>
        </div>
      </header>

      <main>
        {/* Chamada */}
        <section className="relative">
          <div aria-hidden className="tt-grade pointer-events-none absolute inset-x-0 top-[-80px] h-[900px]" />
          <div aria-hidden className="tt-brilho pointer-events-none absolute left-1/2 top-[-260px] h-[720px] w-[1100px] -translate-x-1/2 rounded-full bg-[radial-gradient(closest-side,rgba(255,50,35,.42),transparent)] blur-2xl" />
          <div className="relative max-w-6xl mx-auto px-5 sm:px-6 pt-20 sm:pt-24 text-center">
            <p className="tt-sobe inline-flex items-center gap-2.5 rounded-full border border-white/10 bg-white/5 px-4 py-2 text-xs font-semibold text-zinc-200">
              <span className="tt-pulso w-2 h-2 rounded-full bg-emerald-400" /> Vigia ligado · contas lidas a cada 3 minutos
            </p>
            <h1 className="tt-sobe mt-7 text-[2.7rem] leading-[1.02] sm:text-7xl lg:text-[5.4rem] font-extrabold tracking-[-0.035em] text-white text-balance" style={{ animationDelay: '.08s' }}>
              O lucro <span className="tt-destaque whitespace-nowrap">de verdade</span> de cada campanha.
            </h1>
            <p className="tt-sobe mt-7 max-w-2xl mx-auto text-lg sm:text-xl leading-relaxed text-zinc-300" style={{ animationDelay: '.16s' }}>
              A TrueTrack cruza o gasto do Google Ads com as vendas confirmadas, vigia todas as contas 24 horas e devolve cada conversão ao Google.
            </p>
            <div className="tt-sobe mt-9 flex flex-wrap justify-center gap-3" style={{ animationDelay: '.24s' }}>
              <Link href="/auth/login" className={botaoForte}>Entrar no painel <ArrowRight className="w-4 h-4" /></Link>
              <a href="#recursos" className={`${botao} border border-white/15 bg-white/5 text-white hover:bg-white/10`}>Ver o que ela faz</a>
            </div>
            <p className="tt-sobe mt-6 text-sm text-zinc-500" style={{ animationDelay: '.3s' }}>Acesso por convite · conexão pelo login oficial do Google</p>

            <div className="tt-sobe relative mt-16" style={{ animationDelay: '.36s' }}>
              <PainelDemo />
              <div className="tt-flutua hidden min-[1400px]:block absolute -left-24 bottom-16 w-64 text-left">
                <div className="rounded-2xl border border-emerald-400/20 bg-[#10201A]/95 p-4 shadow-2xl shadow-black/60 backdrop-blur">
                  <p className="text-[11px] font-semibold text-emerald-300 mb-1.5">WhatsApp · grupo da equipe</p>
                  <p className="text-[13px] font-semibold text-white">✅ Campanha aprovada · PF100</p>
                  <p className="text-[12px] text-zinc-300">10 de 10 anúncios aprovados. Já está entregando.</p>
                </div>
              </div>
              <div className="tt-flutua hidden min-[1400px]:block absolute -right-20 -top-8 w-60 text-left" style={{ animationDelay: '1.5s' }}>
                <div className="rounded-2xl border border-white/10 bg-[#1A2136]/95 p-4 shadow-2xl shadow-black/60 backdrop-blur">
                  <p className="flex items-center gap-2 text-[11px] font-semibold text-[#FF8A6B] mb-1.5"><Send className="w-3.5 h-3.5" /> Conversão enviada ao Google</p>
                  <p className="text-2xl font-extrabold text-white tabular-nums">R$ 170,00</p>
                  <p className="text-[12px] text-zinc-400">venda aprovada há 12 segundos</p>
                </div>
              </div>
              <div aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 h-40 bg-gradient-to-t from-[#0D1324] to-transparent" />
            </div>
          </div>
        </section>

        {/* Esteira */}
        <section className="relative py-10 border-y border-white/5 overflow-hidden" aria-label="Com o que a TrueTrack trabalha">
          <div className="tt-esteira flex w-max gap-4">
            {[...integracoes, ...integracoes].map((t, i) => (
              <span key={i} aria-hidden={i >= integracoes.length} className="rounded-full border border-white/10 bg-white/[.03] px-6 py-2.5 text-sm font-medium text-zinc-300 whitespace-nowrap">{t}</span>
            ))}
          </div>
          <div aria-hidden className="pointer-events-none absolute inset-y-0 left-0 w-32 bg-gradient-to-r from-[#0D1324] to-transparent" />
          <div aria-hidden className="pointer-events-none absolute inset-y-0 right-0 w-32 bg-gradient-to-l from-[#0D1324] to-transparent" />
        </section>

        {/* O problema */}
        <section className="max-w-6xl mx-auto px-5 sm:px-6 py-24">
          <div className="max-w-3xl tt-rola">
            <p className={selo}>O problema</p>
            <h2 className="mt-4 text-4xl sm:text-5xl font-extrabold tracking-[-0.03em] text-white text-balance">O Google mostra o gasto. Ele não sabe quanto você lucrou.</h2>
          </div>
          <div className="mt-12 grid gap-5 md:grid-cols-2">
            <div className="rounded-3xl border border-white/10 bg-white/[.02] p-8">
              <p className="text-sm font-bold text-zinc-300">Sem a TrueTrack</p>
              <ul className="mt-6 space-y-4 text-[15px]">
                {['Gasto numa tela, vendas em outra, lucro na planilha.', 'A conta cai e a equipe descobre horas depois.', 'Anúncio reprovado gastando orçamento sem vender.', 'O Google otimiza sem saber quem comprou de verdade.'].map((t) => (
                  <li key={t} className="flex gap-3"><span className="mt-2 w-1.5 h-1.5 rounded-full bg-zinc-600 shrink-0" /> {t}</li>
                ))}
              </ul>
            </div>
            <div className={`${cartao} relative overflow-hidden p-8`}>
              <div aria-hidden className="absolute -right-20 -top-20 h-64 w-64 rounded-full bg-[radial-gradient(closest-side,rgba(255,60,40,.35),transparent)]" />
              <p className="relative text-sm font-bold text-white">Com a TrueTrack</p>
              <ul className="relative mt-6 space-y-4 text-[15px] text-zinc-200">
                {['Gasto, vendas e lucro por campanha, na mesma linha.', 'Aviso no grupo no minuto em que a conta muda.', 'Campanha nova conferida antes de gastar.', 'Cada venda aprovada volta ao Google como conversão.'].map((t) => (
                  <li key={t} className="flex gap-3"><Check className="mt-0.5 w-5 h-5 shrink-0 text-emerald-400" /> {t}</li>
                ))}
              </ul>
            </div>
          </div>
        </section>

        {/* Recursos em mosaico */}
        <section id="recursos" className="max-w-6xl mx-auto px-5 sm:px-6 pb-24 scroll-mt-24">
          <div className="max-w-3xl tt-rola">
            <p className={selo}>Recursos</p>
            <h2 className="mt-4 text-4xl sm:text-5xl font-extrabold tracking-[-0.03em] text-white text-balance">Do clique à venda, sem ponto cego.</h2>
          </div>
          <div className="mt-12 grid gap-5 lg:grid-cols-6 [&>*]:min-w-0">
            <article className={`${cartao} tt-cartao tt-rola lg:col-span-4 p-7 sm:p-8`}>
              <CircleDollarSign className="w-6 h-6 text-[#FF6A4D]" />
              <h3 className="mt-4 text-2xl font-bold text-white">Lucro de verdade, por campanha</h3>
              <p className="mt-2 max-w-xl text-[15px] leading-relaxed">O gasto vem do Google Ads. A venda vem da plataforma de pagamento, quando a compra é aprovada. O painel junta os dois, já sem os reembolsos.</p>
              <div className="mt-6 rounded-2xl border border-white/5 bg-[#10162A] p-4">
                <div className="flex items-end justify-between mb-2">
                  <div><p className="text-[11px] text-zinc-500">Lucro de hoje · exemplo</p><p className="text-3xl font-extrabold text-emerald-400 tabular-nums">R$ 4.950</p></div>
                  <p className="text-[11px] text-zinc-500">no ritmo de hoje: <span className="font-semibold text-zinc-200">R$ 7.300</span></p>
                </div>
                <Grafico altura={130} />
              </div>
            </article>

            <article className={`${cartao} tt-cartao tt-rola lg:col-span-2 p-7 sm:p-8`}>
              <BellRing className="w-6 h-6 text-[#FF6A4D]" />
              <h3 className="mt-4 text-2xl font-bold text-white">Vigia 24 horas</h3>
              <p className="mt-2 text-[15px] leading-relaxed">O que mudou nas contas chega no grupo da equipe, com o que fazer.</p>
              <div className="mt-6 space-y-3">
                <Balao cor="border-red-500/20 bg-[#2A1414]"><p className="font-semibold">🔴 Conta suspensa · PF200</p><p className="text-zinc-300">Estava gastando R$ 96/h. 3 campanhas pararam.</p></Balao>
                <Balao cor="border-amber-400/20 bg-[#2A2210]"><p className="font-semibold">🟠 Orçamento acabando · PF100</p><p className="text-zinc-300">92% usado às 14h.</p></Balao>
              </div>
            </article>

            <article className={`${cartao} tt-cartao tt-rola lg:col-span-2 p-7 sm:p-8`}>
              <Megaphone className="w-6 h-6 text-[#FF6A4D]" />
              <h3 className="mt-4 text-2xl font-bold text-white">Campanha nova conferida</h3>
              <p className="mt-2 text-[15px] leading-relaxed">Antes de gastar, a TrueTrack confere o essencial e avisa o que falta.</p>
              <ul className="mt-6 space-y-2.5 text-sm">
                {[['Página abre', true], ['GTM instalado', true], ['UTMs em todos os anúncios', true], ['Conversão de compra principal', false]].map(([t, ok]) => (
                  <li key={String(t)} className="flex items-center justify-between rounded-xl border border-white/5 bg-[#10162A] px-4 py-2.5 text-zinc-200">
                    {t} <span className={`text-xs font-bold ${ok ? 'text-emerald-400' : 'text-red-400'}`}>{ok ? 'ok' : 'falta'}</span>
                  </li>
                ))}
              </ul>
            </article>

            <article className={`${cartao} tt-cartao tt-rola lg:col-span-2 p-7 sm:p-8`}>
              <Send className="w-6 h-6 text-[#FF6A4D]" />
              <h3 className="mt-4 text-2xl font-bold text-white">Conversões de volta ao Google</h3>
              <p className="mt-2 text-[15px] leading-relaxed">O lance automático passa a aprender com quem comprou de verdade.</p>
              <ol className="mt-6 space-y-2.5 text-sm">
                {['Venda aprovada', 'Clique identificado', 'Conversão no Google Ads'].map((t, i) => (
                  <li key={t} className="flex items-center gap-3 rounded-xl border border-white/5 bg-[#10162A] px-4 py-2.5 text-zinc-200">
                    <span className="w-6 h-6 rounded-md bg-[#FF4433]/15 text-[#FF8A6B] flex items-center justify-center text-xs font-bold">{i + 1}</span> {t} <Check className="ml-auto w-4 h-4 text-emerald-400" />
                  </li>
                ))}
              </ol>
            </article>

            <article className={`${cartao} tt-cartao tt-rola lg:col-span-2 p-7 sm:p-8`}>
              <Network className="w-6 h-6 text-[#FF6A4D]" />
              <h3 className="mt-4 text-2xl font-bold text-white">Todas as contas em uma tela</h3>
              <p className="mt-2 text-[15px] leading-relaxed">Principal e subcontas organizadas, com a situação de cada uma.</p>
              <ul className="mt-6 space-y-2.5 text-sm">
                {CONTAS.map((c) => (
                  <li key={c.nome} className="flex items-center gap-3 rounded-xl border border-white/5 bg-[#10162A] px-4 py-2.5">
                    <span className={`w-2 h-2 rounded-full shrink-0 ${c.cor}`} /><span className="flex-1 truncate text-zinc-200">{c.nome}</span><span className="text-xs text-zinc-500 whitespace-nowrap">{c.estado}</span>
                  </li>
                ))}
              </ul>
            </article>

            {[[Timer, 'Por hora', 'Gasto e vendas hora a hora, para ver a campanha virar antes do fim do dia.'],
              [Wallet, 'Reembolso descontado', 'Reembolso e chargeback saem do lucro e vão ao Google como ajuste.'],
              [Languages, 'Tudo em português', 'Painel, avisos e motivos de reprovação traduzidos. Nada em inglês.']].map(([Icone, t, d]) => {
              const I = Icone as typeof Timer;
              return (
                <article key={String(t)} className={`${cartao} lg:col-span-2 p-7`}>
                  <I className="w-6 h-6 text-[#FF6A4D]" />
                  <h3 className="mt-4 text-xl font-bold text-white">{String(t)}</h3>
                  <p className="mt-2 text-[15px] leading-relaxed">{String(d)}</p>
                </article>
              );
            })}
          </div>
        </section>

        {/* Fluxos */}
        <section id="fluxos" className="max-w-6xl mx-auto px-5 sm:px-6 pb-24 scroll-mt-24">
          <div className="max-w-3xl tt-rola">
            <p className={selo}>Como cada coisa acontece</p>
            <h2 className="mt-4 text-4xl sm:text-5xl font-extrabold tracking-[-0.03em] text-white text-balance">Cada fluxo, passo a passo.</h2>
            <p className="mt-5 text-lg leading-relaxed">Escolha um fluxo e veja o caminho inteiro, com a tela que a equipe usa.</p>
          </div>
          <div className="mt-10"><Fluxos /></div>
        </section>

        {/* Tudo o que o painel faz */}
        <section id="tudo" className="max-w-6xl mx-auto px-5 sm:px-6 pb-24 scroll-mt-24">
          <div className="max-w-3xl tt-rola">
            <p className={selo}>O painel inteiro</p>
            <h2 className="mt-4 text-4xl sm:text-5xl font-extrabold tracking-[-0.03em] text-white text-balance">Mais de 35 telas. Uma só verdade sobre o seu tráfego.</h2>
            <p className="mt-5 text-lg leading-relaxed">Escolha uma área para ver o que ela entrega.</p>
          </div>
          <div className="mt-12"><TudoQueFaz /></div>
        </section>

        {/* Números */}
        <section className="relative border-y border-white/5">
          <div aria-hidden className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_60%_100%_at_50%_100%,rgba(255,50,35,.14),transparent)]" />
          <dl className="relative max-w-6xl mx-auto px-5 sm:px-6 py-16 grid grid-cols-2 lg:grid-cols-4 gap-x-6 gap-y-10 text-center">
            {[['140', 'contas do Google Ads acompanhadas'], ['3 min', 'entre uma leitura e outra nas contas que estão gastando'], ['24 h', 'de vigia, todos os dias'], ['100%', 'em português, do painel ao aviso']].map(([n, t]) => (
              <div key={t}>
                <dt className="tt-destaque text-5xl sm:text-6xl font-extrabold tracking-tight tabular-nums">{n}</dt>
                <dd className="mt-3 text-sm leading-snug max-w-[14rem] mx-auto">{t}</dd>
              </div>
            ))}
          </dl>
        </section>

        {/* Como funciona */}
        <section id="como-funciona" className="max-w-6xl mx-auto px-5 sm:px-6 py-24 scroll-mt-24">
          <div className="max-w-3xl tt-rola">
            <p className={selo}>Como funciona</p>
            <h2 className="mt-4 text-4xl sm:text-5xl font-extrabold tracking-[-0.03em] text-white text-balance">Três passos e a conta está no painel.</h2>
          </div>
          <ol className="relative mt-14 grid gap-10 md:gap-5 md:grid-cols-3">
            <li aria-hidden className="hidden md:block absolute left-[8%] right-[8%] top-9 h-px bg-gradient-to-r from-transparent via-[#FF4433]/60 to-transparent" />
            {[[ShieldCheck, 'Conecte a conta', 'O dono da conta entra com o login do Google e autoriza o acesso na tela de permissão do próprio Google.'],
              [Wallet, 'Ligue as vendas', 'A plataforma de pagamento avisa a TrueTrack a cada compra aprovada, reembolso ou chargeback.'],
              [BarChart3, 'Acompanhe e decida', 'Lucro por campanha no painel, avisos no grupo e conversões voltando ao Google, sozinho.']].map(([Icone, t, d], i) => {
              const I = Icone as typeof Timer;
              return (
                <li key={String(t)} className="relative">
                  <span className="relative z-10 flex h-[72px] w-[72px] items-center justify-center rounded-2xl border border-white/10 bg-[#141A2C] shadow-[0_0_40px_-8px_rgba(255,60,40,.55)]"><I className="w-7 h-7 text-[#FF6A4D]" /></span>
                  <p className="mt-6 text-xs font-bold text-zinc-500 tabular-nums">PASSO 0{i + 1}</p>
                  <h3 className="mt-1 text-2xl font-bold text-white">{String(t)}</h3>
                  <p className="mt-3 text-[15px] leading-relaxed max-w-sm">{String(d)}</p>
                </li>
              );
            })}
          </ol>
        </section>

        {/* Segurança */}
        <section id="seguranca" className="max-w-6xl mx-auto px-5 sm:px-6 pb-24 scroll-mt-24">
          <div className={`${cartao} grid gap-10 p-8 sm:p-12 lg:grid-cols-2 lg:items-center`}>
            <div>
              <p className={selo}>Segurança e privacidade</p>
              <h2 className="mt-4 text-3xl sm:text-4xl font-extrabold tracking-[-0.03em] text-white text-balance">A conta é sua. O acesso também.</h2>
              <p className="mt-5 text-[15px] leading-relaxed">
                A conexão usa a API oficial do Google Ads e a Data Manager API, com os escopos <code className="text-zinc-200">adwords</code> e <code className="text-zinc-200">datamanager</code>.
                Detalhes na <Link href="/politica-privacidade" className="text-white underline underline-offset-4 decoration-white/30 hover:decoration-white">Política de Privacidade</Link> e
                nos <Link href="/termos-uso" className="text-white underline underline-offset-4 decoration-white/30 hover:decoration-white">Termos de Uso</Link>.
              </p>
            </div>
            <ul className="space-y-4 text-[15px] text-zinc-200">
              {['Nunca pedimos nem guardamos a senha do Google.', 'Os dados de uma conta não são vendidos nem misturados com os de outro anunciante.',
                'E-mail e telefone do comprador vão ao Google embaralhados (SHA-256).', 'Toda alteração numa conta parte de alguém com login no painel, e fica registrada.',
                'O dono da conta pode retirar o acesso quando quiser.'].map((t) => (
                <li key={t} className="flex gap-3"><Check className="mt-0.5 w-5 h-5 shrink-0 text-emerald-400" /> {t}</li>
              ))}
            </ul>
          </div>
        </section>

        {/* Dúvidas */}
        <section id="duvidas" className="max-w-3xl mx-auto px-5 sm:px-6 pb-24 scroll-mt-24">
          <p className={`${selo} text-center`}>Dúvidas</p>
          <h2 className="mt-4 mb-10 text-4xl sm:text-5xl font-extrabold tracking-[-0.03em] text-white text-center">Perguntas frequentes</h2>
          <div className="space-y-3">
            {DUVIDAS.map(([p, r]) => (
              <details key={p} className="group rounded-2xl border border-white/10 bg-white/[.02] px-6 open:bg-white/[.04] transition-colors">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-4 py-5 text-base font-semibold text-white [&::-webkit-details-marker]:hidden">
                  {p} <ChevronDown className="w-5 h-5 shrink-0 text-zinc-500 transition-transform group-open:rotate-180" />
                </summary>
                <p className="pb-6 text-[15px] leading-relaxed">{r}</p>
              </details>
            ))}
          </div>
        </section>

        {/* Chamada final */}
        <section id="contato" className="max-w-6xl mx-auto px-5 sm:px-6 pb-20 scroll-mt-24">
          <div className={`${cartao} relative overflow-hidden px-6 py-16 sm:px-12 sm:py-20 text-center`}>
            <div aria-hidden className="tt-brilho pointer-events-none absolute left-1/2 bottom-[-340px] h-[560px] w-[900px] -translate-x-1/2 rounded-full bg-[radial-gradient(closest-side,rgba(255,50,35,.5),transparent)]" />
            <div className="relative">
              <h2 className="text-4xl sm:text-6xl font-extrabold tracking-[-0.035em] text-white text-balance">Pare de decidir <span className="tt-destaque">no escuro.</span></h2>
              <p className="mt-5 max-w-xl mx-auto text-lg text-zinc-300">Já tem acesso? Entre no painel. Ainda não tem? Fale com a equipe.</p>
              <div className="mt-9 flex justify-center"><Link href="/auth/login" className={botaoForte}>Entrar no painel <ArrowRight className="w-4 h-4" /></Link></div>
              <p className="mt-7 text-sm">Contato: <span className="select-all font-semibold text-white">{EMAIL}</span></p>
            </div>
          </div>
          <p lang="en" className="mt-8 text-xs leading-relaxed text-zinc-600 max-w-3xl">
            <strong className="text-zinc-500">About TrueTrack (English).</strong> TrueTrack is the platform Sua Empresa uses to manage and measure Google Ads accounts: reporting,
            account health monitoring, campaign management and offline conversion upload through the Google Ads API. Accounts are connected by their owners through Google OAuth.
            Access is by invitation only; there is no public sign-up.
          </p>
        </section>
      </main>

      <footer className="border-t border-white/5">
        <div className="max-w-6xl mx-auto px-5 sm:px-6 py-8 flex flex-wrap items-center justify-between gap-4 text-xs text-zinc-500">
          <span>© {new Date().getFullYear()} TrueTrack · Sua Empresa</span>
          <span className="flex gap-6">
            <Link href="/politica-privacidade" className="hover:text-zinc-200">Privacidade</Link>
            <Link href="/termos-uso" className="hover:text-zinc-200">Termos</Link>
            <Link href="/auth/login" className="hover:text-zinc-200">Entrar</Link>
          </span>
        </div>
      </footer>
    </div>
  );
}
