'use client';

import { usePeriodo } from '@/contexts/PeriodoContext';

import { useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import { TopBar } from '@/components/dashboard/TopBar';
import { ComparativoProdutos } from '@/components/dashboard/ComparativoProdutos';
import { CentralConteudo } from '@/app/dashboard/central/page';
import { ConexoesConteudo } from '@/app/dashboard/conexoes/page';
import { MetricasConteudo } from '@/app/dashboard/metricas';
import { GradeProdutoConta } from '@/components/dashboard/GradeProdutoConta';
import { ControleDeContas } from '@/components/dashboard/ControleDeContas';
import { CampanhasTikTok } from '@/components/dashboard/CampanhasTikTok';
import { CampanhasInteligentes } from '@/app/dashboard/google-ads/CampanhasInteligentes';
import { SugadoresDeRoi } from '@/components/dashboard/SugadoresDeRoi';
import { ProjecaoEVerba } from '@/components/dashboard/ProjecaoEVerba';
import { SituacaoDasVendas } from '@/components/dashboard/SituacaoDasVendas';
import { telaPorChave, TELAS_SEM_PERIODO_NO_TOPO } from '@/components/dashboard/telas';
import { TagUpfiyGeral } from '@/components/dashboard/TagUpfiy';
import { SaudeDasContas } from '@/components/dashboard/SaudeDasContas';
import { VendasPorCliente } from '@/components/dashboard/VendasPorCliente';
import { SaudeDoRastreio } from '@/components/dashboard/SaudeDoRastreio';
import { cartao, CabecalhoCartao } from '@/components/dashboard/PecasUtmify';
import { useProduct } from '@/contexts/ProductContext';

// DASH GERAL: o mesmo menu do dashboard de produto, valendo para TODOS os produtos.
// Resumo, Google e Integrações são próprios daqui. Notificações, Taxas, Despesas e Eventos do geral
// são as telas da empresa que já existem — abrimos elas, em vez de criar uma cópia.
//
// Resumo, Central e Comparativo eram uma rolagem só (3 telas coladas) — ficava
// enorme e repetia a barra de filtro. Agora são abas separadas, como a Central e
// o Comparativo de produto já são no menu do dashboard de produto individual.

// Endereços antigos do geral que eram só um cartão com link (ou cópia de outra tela): abrem direto a tela de verdade.
const REDIRECIONA: Record<string, string> = {
  notificacoes: '/dashboard/notifications',
  eventos: '/dashboard/geral/rastreadas',
  tag: '/dashboard/geral/integracoes?aba=pixel', // mesma tela de Integrações → Pixel
};
// Sem o filtro de período na faixa do topo: a tela já tem o dela (Google, TikTok) ou não usa período (Integrações).
const SEM_PERIODO_NO_TOPO = new Set(['google', 'tiktok', 'kwai', 'taboola', 'integracoes', 'saude', ...TELAS_SEM_PERIODO_NO_TOPO]);

export default function DashGeral() {
  const params = useParams() as { secao?: string[] };
  const secao = params.secao?.[0] || '';
  const { periodo: dateRange, setPeriodo: setDateRange } = usePeriodo(); // período global do painel
  // DASH GERAL = todos os produtos. Sem isso, o filtro do último produto aberto (guardado no navegador) ficava valendo aqui
  // e a tela mostrava só aquele produto — foi o que apareceu ao abrir /dashboard/geral/google direto pelo endereço.
  const { setActiveProductId } = useProduct();
  useEffect(() => { setActiveProductId(null); // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [aviso, setAviso] = useState<{ tipo: 'ok' | 'erro'; titulo: string; detalhe?: string } | null>(null);
  const router = useRouter();
  const destino = REDIRECIONA[secao];
  useEffect(() => { if (destino) router.replace(destino); }, [destino, router]);
  // Telas da lista única (Criativos, Vendas Rastreadas, Lucro Real…): a mesma tela do dashboard do produto, aqui com todos os produtos.
  const tela = telaPorChave(secao);
  const TITULOS: Record<string, [string, string]> = {
    central: ['Central da Operação', 'Tudo que importa hoje, de todos os produtos.'],
    comparativo: ['Comparativo de produtos', 'Use essa tela para comparar o resultado de cada produto.'],
    google: ['Google', 'Use essa tela para ver e ajustar as campanhas do Google de todos os produtos.'],
    tiktok: ['TikTok', 'Use essa tela para ver as campanhas do TikTok de todos os produtos.'],
    integracoes: ['Integrações', 'Produtos, contas de anúncio, pagamentos e a TAG TrueTrack.'],
    kwai: ['Kwai', 'Campanhas do Kwai.'],
    taboola: ['Taboola', 'Campanhas do Taboola.'],
    saude: ['Saúde das Contas', 'Contas do Google: rodando, com alerta ou suspensas.'],
    clientes: ['Vendas por Cliente', 'Front + bump + upsell do mesmo cliente = uma venda.'],
    rastreio: ['Saúde do Rastreio', 'Vendas que chegaram sem clique, sem UTM ou sem o script.'],
  };
  // Telas da lista que já trazem a própria margem (p-4/p-6): aqui entram sem a margem do contêiner, senão ficava dobrada.
  const margemPropria = !!tela && ['criativos', 'utms', 'taxas', 'despesas', 'relatorios', 'rastreadas', 'aovivo', 'canais'].includes(tela.chave);
  const [tituloDaSecao, subtituloDaSecao] = TITULOS[secao] ?? (tela ? [tela.rotulo, 'Todos os produtos.'] : ['DASH GERAL', 'Todos os produtos.']);

  // Resumo = só os indicadores (a MetricasConteudo já tem a própria TopBar com filtro
  // de data e produto). As outras abas usam a TopBar simples abaixo.
  if (secao === '' || secao === 'metricas') {
    return (
      <div className="flex flex-col min-h-full">
        <MetricasConteudo
          topo={<><ProjecaoEVerba recolhida /><SituacaoDasVendas dateRange={dateRange} /><SugadoresDeRoi compacto /></>}
          rodape={() => (
            <div className="pt-2 flex flex-wrap gap-1.5">
              <Link href="/dashboard/geral/central" className="px-3 py-1.5 rounded-lg text-xs border border-white/10 text-zinc-400 hover:text-zinc-200 hover:border-white/20">
                Ver Central da Operação →
              </Link>
              <Link href="/dashboard/geral/comparativo" className="px-3 py-1.5 rounded-lg text-xs border border-white/10 text-zinc-400 hover:text-zinc-200 hover:border-white/20">
                Ver Comparativo de Produtos →
              </Link>
            </div>
          )}
        />
      </div>
    );
  }

  // Controle de contas: tela própria, sem as abas nem o filtro de data (as janelas são fixas: hoje, 7 e 30 dias, total).
  if (secao === 'contas-controle') {
    return (
      <div className="min-h-screen">
        <TopBar title="Controle de contas" subtitle="Todas as contas do Google Ads" showDateFilter={false} />
        <div className="p-4 sm:p-6 min-w-0"><ControleDeContas /></div>
      </div>
    );
  }

  if (destino) return null;

  return (
    <div className="min-h-screen">
      {/* Padrão UTMify: o topo mostra o nome do dashboard; o título da tela fica no cartão dela (antes aparecia duas vezes). */}
      <TopBar title="Dashboard - DASH GERAL" subtitle={`${tituloDaSecao} — ${subtituloDaSecao}`} dateRange={dateRange} onDateRangeChange={setDateRange} showDateFilter={!SEM_PERIODO_NO_TOPO.has(secao)} />
      <div className={margemPropria ? 'space-y-4' : 'p-4 sm:p-6 space-y-4'}>
        {aviso && <p className={`text-xs ${aviso.tipo === 'ok' ? 'text-[#28C76F]' : 'text-red-400'}`}>{aviso.titulo}{aviso.detalhe ? ` — ${aviso.detalhe}` : ''}</p>}
        {tela && tela.escopo === 'ambos' && <div key={tela.chave}>{tela.render(null)}</div>}
        {secao === 'central' && <CentralConteudo />}
        {secao === 'comparativo' && <ComparativoProdutos dateRange={dateRange} />}
        {secao === 'google' && <CampanhasInteligentes dateRange={dateRange} aviso={(tipo, titulo, detalhe) => setAviso({ tipo, titulo, detalhe })} />}
        {secao === 'tiktok' && <CampanhasTikTok />}
        {secao === 'integracoes' && <TagUpfiyGeral />}
        {secao === 'saude' && <SaudeDasContas />}
        {secao === 'clientes' && <VendasPorCliente dateRange={dateRange} />}
        {secao === 'rastreio' && <SaudeDoRastreio dateRange={dateRange} />}
        {/* Kwai e Taboola: o TrueTrack ainda não conecta conta dessas plataformas. Tela simples, no lugar da tabela de campanhas da UTMify. */}
        {(secao === 'kwai' || secao === 'taboola') && (
          <div className={cartao}>
            <CabecalhoCartao titulo={tituloDaSecao} subtitulo={`Use essa tela para ver as campanhas do ${tituloDaSecao} de todos os produtos.`} />
            <p className="px-[14px] py-10 text-center text-[13px] text-[#b4b7bd]">Nenhuma conta do {tituloDaSecao} conectada. Em breve.</p>
          </div>
        )}
      </div>
    </div>
  );
}
