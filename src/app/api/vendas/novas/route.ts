import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/supabase';
import { d1Query, PREFIXOS_CACHE_CONTAS } from '@/lib/d1';
import { cacheEsquecer } from '@/lib/cache';
import { chaveConfig, normalizarConfig, textoAviso, valorDoAviso } from '@/lib/produto-config';
import { converterMoeda, formatarMoeda } from '@/lib/fx';

// Avisos de venda ao vivo para o painel aberto: o componente AvisoDeVenda chama
// `?after=<último id visto>` a cada 20 s e mostra o que chegou. Respeita a config do
// produto (painel ligado, aprovadas/pendentes, mostrar valor/nome/campanha).
// `after=0` devolve só o id atual (ponto de partida), sem itens.
const EVENTOS: Record<string, { rotulo: string; pendente: boolean }> = {
  purchase: { rotulo: 'Venda aprovada', pendente: false },
  pix_generated: { rotulo: 'Pix gerado', pendente: true },
  payment_refused: { rotulo: 'Cartão recusado', pendente: true },
};

let ultimoVisto = 0; // último id de purchases que este processo já viu

export async function GET(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const after = Number(new URL(request.url).searchParams.get('after') || 0);
  const ultimo = Number((await d1Query('SELECT MAX(id) AS m FROM purchases'))[0]?.m || 0);
  // Chegou venda (ou pix, recusa, reembolso): esquece as contas guardadas por 45 s (Campanhas, Visão geral…), pra tela que
  // recarregar por causa deste aviso já vir com a venda. Esta rota é chamada a cada 20 s por todo painel aberto.
  if (ultimo !== ultimoVisto) {
    if (ultimoVisto) cacheEsquecer(...PREFIXOS_CACHE_CONTAS);
    ultimoVisto = ultimo;
  }
  if (!after || after >= ultimo) return NextResponse.json({ ultimo, itens: [] });

  const rows = await d1Query(
    `SELECT p.id, p.created_at, p.event_name, p.product_name, p.purchase_type, p.utm_campaign, p.platform,
            p.value, p.commission, p.currency, up.label
     FROM purchases p LEFT JOIN upfiy_products up ON up.name = p.product_name
     WHERE p.id > ? AND p.event_name IN ('purchase', 'pix_generated', 'payment_refused') ORDER BY p.id LIMIT 20`,
    [after]
  );
  if (!rows.length) return NextResponse.json({ ultimo, itens: [] });

  const nomes = [...new Set(rows.map((r) => String(r.product_name || '')).filter(Boolean))];
  const cfgRows = nomes.length
    ? await d1Query(`SELECT key, value FROM kv_config WHERE key IN (${nomes.map(() => '?').join(',')})`, nomes.map(chaveConfig))
    : [];
  const cfgDe = (nome: string) => {
    const r = cfgRows.find((c) => c.key === chaveConfig(nome));
    try { return normalizarConfig(r ? JSON.parse(String(r.value)) : null); } catch { return normalizarConfig(null); }
  };

  const itens: any[] = [];
  for (const r of rows) {
    const ev = EVENTOS[String(r.event_name)];
    if (!ev) continue;
    const nome = String(r.product_name || '');
    const cfg = cfgDe(nome);
    if (!cfg.painel) continue;
    if (ev.pendente ? !cfg.notificacoes.pendentes : !cfg.notificacoes.aprovadas) continue;
    // Valor na moeda de exibição do dashboard (Avançado → Editar → Moeda). Qual valor: Notificações → "Valor da venda"
    // (Comissão = o que sobra para nós, ex. Kirvano 4%; Total = bruto; Líquido = comissão − imposto/taxa extra/custo do produto).
    const bruto = Number(r.value || 0), moedaVenda = String(r.currency || 'BRL'), n = cfg.notificacoes;
    const custo = n.valor_tipo === 'liquido' && cfg.taxas.custo_por_venda > 0
      ? (await converterMoeda(cfg.taxas.custo_por_venda, 'BRL', moedaVenda)).valor : 0; // custo é em R$
    const valorAviso = valorDoAviso(bruto, Number(r.commission || 0), n.valor_tipo, ev.pendente, cfg.taxas, custo);
    const conv = await converterMoeda(valorAviso ?? bruto, moedaVenda, cfg.exibicao.moeda);
    const rotulo = String(r.label || nome || 'produto não identificado');
    itens.push({
      id: Number(r.id), quando: String(r.created_at), evento: String(r.event_name), aprovada: !ev.pendente,
      produto: nome, rotulo, tipo: String(r.purchase_type || 'front'), valor: conv.valor, moeda: conv.moeda, plataforma: String(r.platform || ''),
      texto: textoAviso(n, { evento: ev.rotulo, dashboard: rotulo, produto: nome, valor: valorAviso === null ? null : formatarMoeda(conv.valor, conv.moeda), campanha: r.utm_campaign ? String(r.utm_campaign) : null }),
    });
  }
  return NextResponse.json({ ultimo, itens });
}
