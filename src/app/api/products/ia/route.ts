import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/supabase';
import { acharProduto } from '@/lib/produtos';
import { chatIA, type ChatMsg } from '@/lib/ai-chat';
import { listLiveAccounts } from '@/lib/google-ads-d1';

// Chat de IA do dashboard do produto. O contexto é montado das mesmas APIs que a tela usa (painel do
// produto, campanhas) — só números e nomes de campanha/criativo, nunca e-mail/telefone/nome de cliente.
//
// A IA responde e, quando faz sentido, PROPÕE ações num bloco JSON no fim da resposta. Nada roda aqui:
// a tela mostra cada ação num cartão com botão "Aplicar" e só /api/products/ia/executar mexe no Google,
// depois do clique da pessoa. Ação que aponta pra campanha que não está no contexto é descartada.
export const maxDuration = 90;

export type AcaoIA = {
  tipo: 'pausar' | 'ativar' | 'orcamento' | 'meta_cpa' | 'duplicar' | 'novo_teste';
  campanha_id: string; campanha: string; conta: string;
  valor?: number; nome?: string; videos?: string[]; motivo: string;
  para_conta?: string; para_conta_nome?: string; // duplicar/novo_teste em OUTRA conta conectada
};
const TIPOS = new Set(['pausar', 'ativar', 'orcamento', 'meta_cpa', 'duplicar', 'novo_teste']);

async function lerJson(url: string, cookie: string) {
  try {
    const r = await fetch(url, { headers: { cookie }, cache: 'no-store', signal: AbortSignal.timeout(25_000) });
    return r.ok ? await r.json() : null;
  } catch { return null; }
}

/** Separa o bloco <<acoes>>[...]<<fim>> do texto e valida cada ação contra as campanhas do contexto. */
function extrairAcoes(texto: string, campanhas: any[], contas: { customerId: string; label: string }[]): { texto: string; acoes: AcaoIA[] } {
  const m = texto.match(/<<acoes>>([\s\S]*?)<<fim>>/);
  if (!m) return { texto, acoes: [] };
  const limpo = texto.replace(m[0], '').trim();
  let lista: any[] = [];
  try { lista = JSON.parse(m[1].trim()); } catch { return { texto: limpo, acoes: [] }; }
  if (!Array.isArray(lista)) return { texto: limpo, acoes: [] };
  const porId = new Map(campanhas.map((c) => [c.id, c]));
  const acoes: AcaoIA[] = [];
  for (const a of lista.slice(0, 6)) {
    if (!a || !TIPOS.has(a.tipo)) continue;
    const c = porId.get(String(a.campanha_id));
    if (!c) continue; // a IA só pode agir no que ela viu
    const acao: AcaoIA = { tipo: a.tipo, campanha_id: c.id, campanha: c.name, conta: c.account_name, motivo: String(a.motivo || '').slice(0, 240) };
    if (a.tipo === 'orcamento' || a.tipo === 'meta_cpa') {
      const v = Number(a.valor);
      if (!(v > 0)) continue;
      acao.valor = Math.round(v * 100) / 100;
    }
    if (a.tipo === 'duplicar' || a.tipo === 'novo_teste') {
      acao.nome = String(a.nome || '').slice(0, 120) || undefined;
      if (a.valor > 0) acao.valor = Math.round(Number(a.valor));
      const alvo = String(a.para_conta || '').replace(/\D/g, '');
      if (alvo && alvo !== c.customer_id) {
        const k = contas.find((x) => x.customerId === alvo);
        if (!k) continue; // só conta conectada e viva que a IA viu no contexto
        acao.para_conta = k.customerId; acao.para_conta_nome = k.label;
      }
    }
    if (a.tipo === 'novo_teste') {
      const vids = (Array.isArray(a.videos) ? a.videos : []).map(String).filter((v: string) => /^[A-Za-z0-9_-]{11}$/.test(v));
      if (!vids.length) continue; // sem vídeo do usuário, não tem teste
      acao.videos = vids.slice(0, 5);
    }
    acoes.push(acao);
  }
  return { texto: limpo, acoes };
}

export async function POST(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const body = await request.json().catch(() => ({}));
  const produto = await acharProduto(String(body.product || ''));
  if (!produto) return NextResponse.json({ error: 'Produto não encontrado.' }, { status: 404 });
  const mensagens: ChatMsg[] = Array.isArray(body.mensagens)
    ? body.mensagens.filter((m: any) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string').slice(-12).map((m: any) => ({ role: m.role, content: String(m.content).slice(0, 4000) }))
    : [];
  if (!mensagens.length || mensagens[mensagens.length - 1].role !== 'user') return NextResponse.json({ error: 'Mande uma pergunta.' }, { status: 400 });

  const origem = new URL(request.url).origin;
  const cookie = request.headers.get('cookie') || '';
  const pid = encodeURIComponent(produto.name);
  const [painel, camps, vivas] = await Promise.all([
    lerJson(`${origem}/api/products/painel?range=30d&product_id=${pid}`, cookie),
    lerJson(`${origem}/api/dashboard/campaigns?range=30d&product_id=${pid}`, cookie),
    listLiveAccounts().catch(() => [] as any[]),
  ]);
  const campanhas: any[] = (camps?.campaigns || []).slice(0, 40);
  const contas = (vivas as any[]).map((a) => ({ customerId: String(a.customerId), label: String(a.label || a.customerId) }));

  // Contexto enxuto: o que a IA precisa pra raciocinar, sem lixo.
  const r = painel?.resumo || {};
  const contexto = {
    produto: produto.label || produto.name, tipo: produto.kind, meta_cpa: produto.cpaTarget,
    periodo: painel?.periodo,
    ultimos_30_dias: { vendas: r.vendas, receita_brl: r.receita, gasto_brl: r.gasto, lucro_brl: r.lucro, cpa_real: r.cpa, roas: r.roas, ticket: r.ticket, reembolso_pct: r.reembolsoPct, cobertura_gasto_pct: r.cobertura, vendas_periodo_anterior: r.vendasAnt, receita_anterior: r.receitaAnt },
    funil: painel?.funil ? { visitantes: painel.funil.visitantes, cliques_checkout: painel.funil.checkouts, vendas: painel.funil.vendas } : null,
    avisos: painel?.avisos,
    contas_conectadas: contas, // vivas (não suspensas); "duplicar" pode apontar pra uma delas com para_conta
    campanhas: campanhas.map((c: any) => ({
      id: c.id, nome: c.name, conta: c.account_name, tipo: c.campaign_type, status: c.status, orcamento_dia: c.daily_budget, meta_cpa: c.cpa_target,
      gasto: c.spend, vendas: c.sales, receita: c.revenue, cpa: c.cpa, roas: c.roas, lucro: c.profit,
      impressoes: c.impressions, cliques: c.clicks, ctr: c.ctr, cpc: c.cpc, veredito: c.veredito, motivo: c.porque,
      conta_suspensa: c.account_suspended, limitada_pelo_orcamento: c.limited_by_budget, orcamento_compartilhado: c.budget_shared,
    })),
  };

  const system = `Você é o analista de tráfego do painel TrueTrack, falando com o dono de uma operação de infoprodutos (Google Ads). Responda em português do Brasil, curto e direto, em tópicos quando ajudar.
Regras:
- Use SÓ os números do contexto abaixo. Vendas, CPA, ROAS e lucro são REAIS (da plataforma de pagamento). "Google diz" não está aqui de propósito.
- Se um dado não estiver no contexto, diga que não tem, não invente.
- Nunca recomende cortar campanha por dado que falta (cobertura de gasto baixa, conta suspensa, veredito "conferir"). Diga o que completar primeiro.
- Sugestões de orçamento: escalar só campanha com CPA real abaixo da meta há vários dias; sempre em % (ex.: +20%), nunca dobrar de uma vez.
- Se pedirem texto de anúncio, entregue 3 a 5 variações curtas, sem promessas de ganho garantido.

AÇÕES: você pode PROPOR ações. Elas só acontecem se a pessoa clicar em "Aplicar" no painel — deixe isso claro no texto. Quando propuser, termine a resposta com este bloco (JSON válido, sem comentários):
<<acoes>>
[{"tipo":"pausar","campanha_id":"<id do contexto>","motivo":"..."}]
<<fim>>
Tipos e regras:
- "pausar" / "ativar": só campanha com status ENABLED / PAUSED, respectivamente. Nunca pausar veredito "conferir" ou "sem_dados".
- "orcamento": "valor" = novo orçamento por dia em R$, no máximo 30% acima ou 50% abaixo do atual, nunca em campanha com orcamento_compartilhado.
- "meta_cpa": "valor" = nova meta de CPA em R$.
- "duplicar": clona a campanha (mesmo anúncio) — nasce PAUSADA. Opcional: "nome", "valor" (orçamento/dia) e "para_conta" (customer_id de contas_conectadas) pra criar em OUTRA conta — use quando pedirem pra subir o modelo numa conta nova; avise que público/lista de remarketing e logo não vão junto.
- "novo_teste": só quando o usuário colou links/IDs do YouTube na conversa; "videos" = lista de IDs de 11 caracteres; opcional "nome", "valor" e "para_conta". Só campanha Demand Gen.
- No máximo 4 ações por resposta, só as que você defenderia. Se não houver ação clara, não inclua o bloco.
Contexto (JSON): ${JSON.stringify(contexto)}`;

  try {
    const { texto, modelo } = await chatIA(system, mensagens, 1400);
    const { texto: resposta, acoes } = extrairAcoes(texto, campanhas, contas);
    return NextResponse.json({ ok: true, resposta, acoes, modelo });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    if (msg === 'NO_AI_KEY') return NextResponse.json({ error: 'NO_AI_KEY' }, { status: 400 });
    return NextResponse.json({ error: msg.slice(0, 200) }, { status: 502 });
  }
}
