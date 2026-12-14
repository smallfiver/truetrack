'use client';

import { CriativosConteudo } from '@/app/dashboard/criativos/page';
import { UTMsConteudo } from '@/app/dashboard/utms/page';
import { FunilConteudo } from '@/app/dashboard/funil/page';
import { RelatoriosConteudo } from '@/app/dashboard/reports/page';
import { TaxasConteudo } from '@/components/dashboard/TaxasConteudo';
import { PedidosConteudo } from '@/components/dashboard/PedidosConteudo';
import { DespesasConteudo } from '@/app/dashboard/financeiro/page';
import { EntregaveisConteudo } from '@/app/dashboard/entregaveis/page';
import { FunilRecuperacao } from '@/components/dashboard/FunilRecuperacao';
import { TrackingConteudo } from '@/app/dashboard/tracking/page';
import { ConversoesConteudo } from '@/app/dashboard/conversoes/page';
import { RobosConteudo } from '@/app/dashboard/robos/page';
import { CanaisConteudo } from '@/app/dashboard/canais/page';
import { AoVivoConteudo } from '@/app/dashboard/ao-vivo/page';
import { OfflineConteudo } from '@/app/dashboard/offline-conversions/page';
import { ChecoutsConteudo } from '@/app/dashboard/checkouts/page';
import { ChecklistDoProduto } from '@/components/dashboard/ChecklistDoProduto';
import { LtvDoProduto } from '@/components/dashboard/LtvDoProduto';
import { EscalaConteudo } from '@/components/dashboard/EscalaConteudo';
import { FilaDoDia } from '@/components/dashboard/FilaDoDia';
import { RecortesConteudo } from '@/components/dashboard/RecortesConteudo';
import { PaginasConteudo } from '@/components/dashboard/PaginasConteudo';
import { Suspense } from 'react';
import { TagsConteudo } from '@/components/dashboard/TagsTrueTrack';
import { TagUpfiyChecklist, TagUpfiyGeral } from '@/components/dashboard/TagUpfiy';

// LISTA ÚNICA DE TELAS. Cada tela existe uma vez só; o dashboard escolhe o que ela mostra:
//   - no DASH GERAL:  produto = null   -> a tela mostra todos os produtos somados
//   - no dashboard de um produto: produto = "Nome" -> a mesma tela, só dele
// `escopo`: 'ambos' aparece nos dois; 'produto' só faz sentido dentro de uma oferta.
// As telas da EMPRESA (contas, saúde, integrações, regras…) não moram aqui: não mudam por produto.
export type Tela = {
  chave: string;
  rotulo: string;
  grupo: 'Operação' | 'Anúncios' | 'Vendas e rastreamento' | 'Funil e recuperação' | 'Dinheiro' | 'Só neste produto' | 'TAG';
  escopo: 'ambos' | 'produto';
  render: (produto: string | null) => React.ReactNode;
};

const p = (produto: string | null) => produto ?? undefined;

export const TELAS: Tela[] = [
  // TAG TrueTrack: no DASH GERAL é onde se CONFIGURA tudo (produtos, contas do Google, pagamentos); dentro de um produto é só o CHECKLIST,
  // com botão Corrigir que abre o Geral já naquele produto. Grupo 'TAG' não vira grupo do menu (fica no topo).
  { chave: 'tag', rotulo: 'TAG TrueTrack', grupo: 'TAG', escopo: 'ambos', render: (x) => (x ? <TagUpfiyChecklist produto={x} rotulo={x} /> : <Suspense fallback={null}><TagUpfiyGeral /></Suspense>) },
  // Operação: o que o gestor FAZ no dia a dia. A Fila do dia é a porta de entrada; as ações (escalar, resgatar conta, multiplicar) entram aqui depois.
  { chave: 'fila', rotulo: 'Fila do dia', grupo: 'Operação', escopo: 'ambos', render: (x) => <FilaDoDia produtoFixo={p(x)} /> },
  // Anúncios (Google fica de fora daqui: é a tela de campanhas, que tem rota própria nos dois dashboards)
  { chave: 'criativos', rotulo: 'Criativos', grupo: 'Anúncios', escopo: 'ambos', render: () => <CriativosConteudo /> },
  { chave: 'escala', rotulo: 'Escala', grupo: 'Anúncios', escopo: 'ambos', render: (x) => <EscalaConteudo produtoFixo={p(x)} /> },
  { chave: 'canais', rotulo: 'Inteligência de Canais', grupo: 'Anúncios', escopo: 'ambos', render: (x) => <CanaisConteudo produtoFixo={p(x)} /> },
  { chave: 'conversoes', rotulo: 'Conversões no Google', grupo: 'Anúncios', escopo: 'ambos', render: (x) => <ConversoesConteudo produtoFixo={p(x)} /> },

  { chave: 'tags', rotulo: 'Tags TrueTrack', grupo: 'Anúncios', escopo: 'ambos', render: () => <TagsConteudo semTopBar /> },

  // Vendas e rastreamento
  { chave: 'aovivo', rotulo: 'Ao Vivo', grupo: 'Vendas e rastreamento', escopo: 'ambos', render: (x) => <AoVivoConteudo produtoFixo={p(x)} /> },
  { chave: 'rastreadas', rotulo: 'Pedidos', grupo: 'Vendas e rastreamento', escopo: 'ambos', render: () => <PedidosConteudo /> }, // aba 2 = Vendas Rastreadas de antes
  { chave: 'checkouts', rotulo: 'Checkouts', grupo: 'Vendas e rastreamento', escopo: 'ambos', render: () => <ChecoutsConteudo /> },
  { chave: 'utms', rotulo: 'Origens que vendem (UTMs)', grupo: 'Vendas e rastreamento', escopo: 'ambos', render: () => <UTMsConteudo semTopBar /> },
  { chave: 'tracking', rotulo: 'Tracking', grupo: 'Vendas e rastreamento', escopo: 'ambos', render: (x) => <TrackingConteudo produtoFixo={p(x)} /> },
  { chave: 'offline', rotulo: 'Conversões offline', grupo: 'Vendas e rastreamento', escopo: 'ambos', render: (x) => <OfflineConteudo produtoFixo={p(x)} /> },
  { chave: 'robos', rotulo: 'Tráfego de robô', grupo: 'Vendas e rastreamento', escopo: 'ambos', render: (x) => <RobosConteudo produtoFixo={p(x)} /> },

  // Funil e recuperação
  { chave: 'funil', rotulo: 'Funil por página', grupo: 'Funil e recuperação', escopo: 'ambos', render: () => <FunilConteudo /> },
  { chave: 'email', rotulo: 'Funil de e-mail', grupo: 'Funil e recuperação', escopo: 'ambos', render: (x) => <FunilRecuperacao canal="email" produtoFixo={p(x)} /> },
  { chave: 'whatsapp', rotulo: 'Funil de WhatsApp', grupo: 'Funil e recuperação', escopo: 'ambos', render: (x) => <FunilRecuperacao canal="whatsapp" produtoFixo={p(x)} /> },
  { chave: 'entregaveis', rotulo: 'Entregáveis', grupo: 'Funil e recuperação', escopo: 'ambos', render: (x) => <EntregaveisConteudo produtoFixo={p(x)} /> },

  // Dinheiro
  // 09/11/2026 (dono): "remova a sessão Lucro Real". A tela segue em /dashboard/financeiro; despesas ficaram em "Despesas".
  { chave: 'recortes', rotulo: 'Lucro por recorte', grupo: 'Dinheiro', escopo: 'ambos', render: (x) => <RecortesConteudo produtoFixo={p(x)} /> },
  { chave: 'paginas', rotulo: 'Lucro por página', grupo: 'Dinheiro', escopo: 'ambos', render: (x) => <PaginasConteudo produtoFixo={p(x)} /> },
  { chave: 'despesas', rotulo: 'Despesas', grupo: 'Dinheiro', escopo: 'ambos', render: () => <DespesasConteudo /> },
  { chave: 'taxas', rotulo: 'Taxas', grupo: 'Dinheiro', escopo: 'ambos', render: () => <TaxasConteudo /> },
  { chave: 'relatorios', rotulo: 'Relatórios', grupo: 'Dinheiro', escopo: 'ambos', render: () => <RelatoriosConteudo semTopBar /> },

  // Só dentro de um produto
  { chave: 'checklist', rotulo: 'Checklist de configuração', grupo: 'Só neste produto', escopo: 'produto', render: (x) => <ChecklistDoProduto produtoFixo={x ?? ''} /> },
  { chave: 'ltv', rotulo: 'LTV', grupo: 'Só neste produto', escopo: 'produto', render: (x) => <LtvDoProduto produtoFixo={x ?? ''} /> },
  // A "IA do produto" saiu (17/10/2026, decisão do dono): a IA fica só no Agente, no menu da esquerda.
];

export const telaPorChave = (chave: string) => TELAS.find((t) => t.chave === chave);
export const GRUPOS_DE_TELAS: Tela['grupo'][] = ['Operação', 'Anúncios', 'Vendas e rastreamento', 'Funil e recuperação', 'Dinheiro', 'Só neste produto'];

// Telas que já têm o próprio "Período de Visualização" no cartão (ou que não usam período, como Taxas):
// nelas a faixa do topo não repete o filtro de período (era o mesmo filtro duas vezes na tela).
export const TELAS_SEM_PERIODO_NO_TOPO = new Set(['criativos', 'escala', 'utms', 'relatorios', 'rastreadas', 'despesas', 'checkouts', 'conversoes', 'funil', 'taxas', 'tag']);
