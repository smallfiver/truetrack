'use client';

import { useState } from 'react';
import Link from 'next/link';
import { BookOpen, ChevronDown, ChevronRight } from 'lucide-react';
import { TopBar } from '@/components/dashboard/TopBar';
import { card } from '@/lib/ui';

// Guia do time: o fluxo do rastreamento, as regras que mudam resultado e as perguntas que
// o time faz (reunião com o Bryan, 23/09) com a resposta pronta. Texto fixo — nada lê o D1.

const FLUXO: { t: string; d: string }[] = [
  { t: 'Visita na página', d: 'O script do produto (GTM + GA4) grava a visita e carimba o link do checkout com o GCLID.' },
  { t: 'Clique no checkout', d: 'Evento initiate_checkout. É o "clique de compra" que o GA4 e o painel usam.' },
  { t: 'Compra na plataforma', d: 'Kirvano, Kiwify, Hotmart… avisa por webhook. Um webhook por plataforma, o Worker separa por produto.' },
  { t: 'Worker Cloudflare', d: 'Grava a venda no banco D1 com o GCLID e o e-mail. É a fonte de tudo que o painel mostra.' },
  { t: 'Google Ads', d: 'A venda vai na hora pela API Data Manager, numa ação SECUNDÁRIA. Vira primária quando você clica em Virar.' },
  { t: 'Recuperação', d: 'Pix não pago e cartão recusado disparam WhatsApp + e-mail. Quando a pessoa paga, a venda entra pelo mesmo caminho.' },
];

const REGRAS: string[] = [
  'A tag normal do Google fica na página. A nossa conversão entra por trás, pela API, como secundária.',
  'Nunca duas ações primárias para a mesma compra: conta dobrado e o lance sobe errado.',
  'Virar só quando a barra verde encostar na cinza por 7 dias (Conversões no Google).',
  'Valor real em toda venda, com bump e upsell. É o que permite ROAS alvo.',
  'Regra 60/40 por dia: pelo menos 60% do gasto em canais (YouTube). Card "Entrega em canais" no produto.',
  'Exclua canal ruim e robô toda semana: Tráfego de Robô e Inteligência de Canais → "Para excluir".',
  'Escala 30% por vez. CPA subiu → volta ao orçamento mínimo lucrativo.',
  'Uma conta = um produto ligado. Conta com dois produtos sem campanha ligada não sabe de quem é a venda.',
];

const FAQ: { p: string; r: string; onde?: { t: string; href: string } }[] = [
  { p: 'Precisa conectar e-mail do Google para gerar o GTM?', r: 'Não. O "Gerar script" cria GA4 + GTM (com dimensões e públicos) sozinho, com uma conta de serviço na VPS.', onde: { t: 'Integrações do produto', href: '/dashboard/products' } },
  { p: 'Em quanto tempo a venda chega no Google?', r: 'Na hora, pela API Data Manager. Se falhar, tenta de novo a cada 15 min por até 60 dias. No relatório do Google aparece em até 24 h.', onde: { t: 'Conversões no Google', href: '/dashboard/conversoes' } },
  { p: 'O sistema integra com a Kirvano / Hotmart?', r: 'Sim, por webhook: copia a URL em Integrações → Webhooks e cola na plataforma marcando todos os eventos. 8 plataformas + Stripe e Whop por chave.' },
  { p: 'Tiro o pixel do Google da página?', r: 'Não. A tag fica. A nossa conversão entra como secundária e só vira primária quando você clicar em Virar.', onde: { t: 'Conversões no Google', href: '/dashboard/conversoes' } },
  { p: 'Subi um domínio novo ou outro checkout, e agora?', r: 'Cadastra como identificador do produto. O Worker lê em até 60 s, sem deploy.', onde: { t: 'Avançado → Produtos', href: '/dashboard/avancado?aba=produtos' } },
  { p: 'Depende do Claude / IA para funcionar?', r: 'Não. Roda numa VPS + Cloudflare, com bots a cada 15 min. A IA só aparece em criativos e no chat do produto.' },
  { p: 'Qual evento marca o clique de compra?', r: 'initiate_checkout. Depois vêm purchase ou abandoned_checkout, que chegam pelo webhook.' },
  { p: 'Por que não tem page view?', r: 'Para não encher o banco (10 GB). O GA4 do produto tem page view; o painel mostra visita (landing).', onde: { t: 'Analytics por Produto', href: '/dashboard/ga4' } },
  { p: 'Como rastrear order bump, upsell e downsell?', r: 'Cadastra cada um como produto com o tipo certo. A venda liga pelo número do pedido (ou pelo e-mail em até 6 h) e aparece no dash do principal como "vendido junto".', onde: { t: 'Avançado → Produtos', href: '/dashboard/avancado?aba=produtos' } },
  { p: 'Dá para ver canais por conta e por produto?', r: 'Sim. Dash Geral = todas as contas; dentro do produto = só as contas ligadas a ele, com a meta 60/40.', onde: { t: 'Inteligência de Canais', href: '/dashboard/canais' } },
  { p: 'Posso usar o número de WhatsApp da Laila?', r: 'Sim, pelo chip (pareia com código de 8 dígitos). O número é um só para todos os produtos.', onde: { t: 'Recuperação', href: '/dashboard/recuperacao' } },
  { p: 'Os templates do WhatsApp precisam de aprovação?', r: 'Sim, e o painel já envia para a Meta e mostra o status. Editar o texto reenvia.', onde: { t: 'Funil de WhatsApp', href: '/dashboard/funis-whatsapp' } },
  { p: 'Por que a venda não apareceu no Google?', r: '1) sem GCLID no link do checkout; 2) conta sem ação de conversão; 3) token antigo sem o escopo novo. O motivo está no log.', onde: { t: 'Conv. Offline', href: '/dashboard/offline-conversions' } },
  { p: 'Por que o produto não mostra visita?', r: 'Domínio não cadastrado ou script fora da página. Veja o status do pixel em Integrações do produto.' },
  { p: 'Isso otimiza mais que a UTMify?', r: 'Só se a nossa ação for a primária. Aí o Google recebe Pix pago depois, cartão aprovado depois e venda sem cookie — que a tag perde.' },
  { p: 'E se eu apagar um dashboard?', r: 'O produto sai do painel; as vendas ficam no histórico.', onde: { t: 'Avançado → Dashboards', href: '/dashboard/avancado' } },
  { p: 'O banco está enchendo, o que faço?', r: 'Tracking → Limpeza do banco: apaga visitas antigas. Vendas nunca são apagadas.', onde: { t: 'Tracking', href: '/dashboard/tracking' } },
];

const NAO_FAZ: string[] = [
  'Entrega em canais por dia (hoje é por mês).',
  'Campanha por prompt de IA (o "Novo teste" clona um molde trocando os vídeos).',
  'IA na recuperação (áudio, ligação, resposta automática).',
  'Templates de WhatsApp por prompt.',
  'Número de WhatsApp diferente por produto.',
];

export default function AjudaPage() {
  const [aberta, setAberta] = useState<number | null>(null);
  return (
    <div className="flex flex-col min-h-full">
      <TopBar title="Guia do time" subtitle="Como o rastreamento funciona, o que muda resultado e as respostas prontas" showDateFilter={false} />
      <div className="flex-1 p-4 md:p-6 space-y-5">
        <div className={card}>
          <h3 className="text-sm font-semibold text-zinc-100 mb-1">Como funciona</h3>
          <p className="text-xs text-zinc-400 mb-3">Cada venda volta ao Google com valor certo, mesmo sem cookie.</p>
          <ol className="grid gap-2 md:grid-cols-2 xl:grid-cols-3">
            {FLUXO.map((f, i) => (
              <li key={f.t} className={`rounded-lg border p-3 ${i === 4 ? 'border-[#E4E6EB]/40 bg-[#E4E6EB]/5' : 'border-white/10'}`}>
                <p className="text-xs font-semibold text-zinc-100"><span className="text-[#E4E6EB] mr-1.5">{i + 1}.</span>{f.t}</p>
                <p className="text-[11px] text-zinc-400 mt-1">{f.d}</p>
              </li>
            ))}
          </ol>
        </div>

        <div className={card}>
          <h3 className="text-sm font-semibold text-zinc-100 mb-1">Regras de ouro (o que otimiza de verdade)</h3>
          <p className="text-xs text-zinc-400 mb-3">O Google só aprende com a ação de conversão <b className="text-zinc-200">primária</b>. Tudo que é secundário é relatório.</p>
          <ol className="space-y-1.5">
            {REGRAS.map((r, i) => <li key={i} className="text-xs text-zinc-300 flex gap-2"><span className="text-[#E4E6EB] w-4 shrink-0">{i + 1}.</span><span>{r}</span></li>)}
          </ol>
        </div>

        <div className={`${card} !p-0`}>
          <div className="px-5 py-3 border-b border-white/6 flex items-center gap-2">
            <BookOpen className="w-4 h-4 text-[#E4E6EB]" /><h3 className="text-sm font-semibold text-zinc-100">Perguntas do time</h3>
            <span className="text-[11px] text-zinc-500 ml-auto">quando perguntarem &quot;isso otimiza?&quot;: só depois de Virar</span>
          </div>
          {FAQ.map((f, i) => (
            <div key={i} className="border-b border-white/[0.04]">
              <button onClick={() => setAberta(aberta === i ? null : i)} className="w-full flex items-center gap-2 px-5 py-2.5 text-left text-xs text-zinc-200 hover:bg-white/[0.02] cursor-pointer">
                {aberta === i ? <ChevronDown className="w-3.5 h-3.5 text-zinc-500" /> : <ChevronRight className="w-3.5 h-3.5 text-zinc-500" />}{f.p}
              </button>
              {aberta === i && (
                <div className="px-11 pb-3 text-xs text-zinc-400">
                  {f.r}
                  {f.onde && <Link href={f.onde.href} className="ml-2 text-[#E4E6EB] hover:underline">{f.onde.t} →</Link>}
                </div>
              )}
            </div>
          ))}
        </div>

        <div className={card}>
          <h3 className="text-sm font-semibold text-zinc-100 mb-2">O que ainda não faz (não prometa)</h3>
          <ul className="space-y-1">{NAO_FAZ.map((n) => <li key={n} className="text-xs text-zinc-400">• {n}</li>)}</ul>
        </div>
      </div>
    </div>
  );
}
