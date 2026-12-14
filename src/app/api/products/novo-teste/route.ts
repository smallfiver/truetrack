import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/supabase';
import { d1Query } from '@/lib/d1';
import { textoCampanhaCriada } from '@/lib/aviso-campanha';
import { acharProduto, lerProduto } from '@/lib/produtos';
import { findConnectedAccount, listLiveAccounts } from '@/lib/google-ads-d1';
import { lerModelo, criarTeste, youtubeId } from '@/lib/google-ads-teste';
import { avisarGrupo } from '@/lib/wa-bridge';

// "Novo teste": GET lista as campanhas-modelo do produto (por conta) e, com ?campaign_id=, o resumo do
// molde; POST cria a campanha de teste clonando o molde com os vídeos novos, liga ao produto e avisa o grupo.
export const maxDuration = 120;
const lerTags = (v: unknown): string[] => { try { const l = JSON.parse(String(v || '[]')); return Array.isArray(l) ? l.map(String) : []; } catch { return []; } };

export async function GET(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const sp = new URL(request.url).searchParams;
  const produto = await acharProduto(lerProduto(sp));
  if (!produto) return NextResponse.json({ error: 'Produto não encontrado.' }, { status: 404 });

  if (sp.get('campaign_id')) {
    const acc = await findConnectedAccount(String(sp.get('customer_id') || ''));
    if (!acc) return NextResponse.json({ error: 'Conta não conectada.' }, { status: 404 });
    try {
      const m = await lerModelo(acc, String(sp.get('campaign_id')));
      return NextResponse.json({ modelo: { nome: m.nome, orcamentoDia: m.orcamentoDia, bidding: m.bidding, targetCpa: m.targetCpaMicros ? Number(m.targetCpaMicros) / 1e6 : null, locais: m.criteriosCampanha.filter((c) => c.tipo === 'LOCATION').length, idiomas: m.criteriosCampanha.filter((c) => c.tipo === 'LANGUAGE').length, canais: Object.keys(m.grupo?.canais || {}).filter((k) => (m.grupo?.canais as any)[k]), publicos: m.grupo?.criterios.filter((k) => k.type === 'AUDIENCE' || k.type === 'USER_LIST').length || 0, temAnuncio: !!m.anuncio, urlFinal: m.anuncio?.finalUrls?.[0] || null, videosDoMolde: m.anuncio?.videos.map((v) => v.titulo || v.youtubeId).filter(Boolean) || [], textos: { titulos: m.anuncio?.headlines.length || 0, descricoes: m.anuncio?.descriptions.length || 0 } } });
    } catch (e) { return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 400 }); }
  }

  // Moldes: campanhas Demand Gen ativas, ligadas ao produto (por campanha ou por etiqueta da conta).
  const [contas, meta, ligadas] = await Promise.all([
    listLiveAccounts(),
    d1Query("SELECT customer_id, campaign_id, name, status, budget, account_label FROM upfiy_campaign_meta WHERE channel_type = 'DEMAND_GEN' AND status IN ('ENABLED','PAUSED') ORDER BY updated_at DESC"),
    d1Query('SELECT customer_id, campaign_id FROM upfiy_campaign_settings WHERE product_name = ?', [produto.name]),
  ]);
  const contasDoProduto = new Set((contas as any[]).filter((a) => lerTags(a.products).some((t) => t.toLowerCase() === produto.name.toLowerCase())).map((a) => a.customerId));
  const campDoProduto = new Set(ligadas.map((l) => `${l.customer_id}:${l.campaign_id}`));
  const vivas = new Set((contas as any[]).map((a) => a.customerId));
  const modelos = meta
    .filter((m) => vivas.has(String(m.customer_id)) && (campDoProduto.has(`${m.customer_id}:${m.campaign_id}`) || contasDoProduto.has(String(m.customer_id))))
    .map((m) => ({ customerId: String(m.customer_id), campaignId: String(m.campaign_id), nome: String(m.name), status: String(m.status), orcamento: Number(m.budget) || 0, conta: String(m.account_label || m.customer_id), doProduto: campDoProduto.has(`${m.customer_id}:${m.campaign_id}`) }))
    .sort((a, b) => Number(b.doProduto) - Number(a.doProduto) || a.conta.localeCompare(b.conta) || a.nome.localeCompare(b.nome));
  return NextResponse.json({ produto: produto.name, modelos, contas: [...new Set(modelos.map((m) => m.conta))] });
}

export async function POST(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const b = await request.json().catch(() => ({}));
  const produto = await acharProduto(String(b.product || ''));
  if (!produto) return NextResponse.json({ error: 'Produto não encontrado.' }, { status: 404 });
  const acc = await findConnectedAccount(String(b.customer_id || ''));
  if (!acc) return NextResponse.json({ error: 'Conta não conectada.' }, { status: 404 });
  const nome = String(b.nome || '').trim();
  if (nome.length < 4) return NextResponse.json({ error: 'Dê um nome pra campanha de teste.' }, { status: 400 });
  const orcamento = Number(String(b.orcamento ?? '').replace(',', '.'));
  if (!(orcamento > 0)) return NextResponse.json({ error: 'Orçamento por dia inválido.' }, { status: 400 });
  const videos = (Array.isArray(b.videos) ? b.videos : []).map((v: any) => ({ id: youtubeId(String(v.id || v || '')), rotulo: String(v.rotulo || '').trim() })).filter((v: any) => v.id).map((v: any, i: number) => ({ id: v.id as string, rotulo: v.rotulo || `V${i + 1}` }));
  if (!videos.length) return NextResponse.json({ error: 'Nenhum vídeo válido (cole o link ou o ID do YouTube).' }, { status: 400 });
  const ativar = b.ativar !== false;

  try {
    const modelo = await lerModelo(acc, String(b.campaign_id || ''));
    const r = await criarTeste(acc, modelo, { nome, orcamentoDia: orcamento, videos, ativar, targetCpa: b.target_cpa ? Number(b.target_cpa) : null });

    // Liga a campanha nova ao produto e já deixa na cópia local, pra aparecer no dash sem esperar a sincronização.
    await d1Query(`INSERT INTO upfiy_campaign_settings (customer_id, campaign_id, product_name, product_source, updated_at) VALUES (?, ?, ?, 'manual', CURRENT_TIMESTAMP)
      ON CONFLICT(customer_id, campaign_id) DO UPDATE SET product_name = excluded.product_name, product_source = 'manual', updated_at = CURRENT_TIMESTAMP`, [acc.customerId, r.campaignId, produto.name]);
    await d1Query(`INSERT OR REPLACE INTO upfiy_campaign_meta (customer_id, campaign_id, account_label, name, status, channel_type, bidding, budget, updated_at) VALUES (?, ?, ?, ?, ?, 'DEMAND_GEN', ?, ?, CURRENT_TIMESTAMP)`,
      [acc.customerId, r.campaignId, acc.label || acc.customerId, nome, ativar ? 'ENABLED' : 'PAUSED', modelo.bidding, orcamento]);

    // Aviso no grupo: quem subiu, quando, quantos criativos, onde.
    const quem = user.user_metadata?.name || user.email;
    const quando = new Date().toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
    const texto = textoCampanhaCriada({
      teste: true, tipo: 'Demand Gen', produto: produto.label || produto.name, nome, origemNome: modelo.nome,
      contaDestino: acc.label || acc.customerId, orcamento, ativa: ativar,
      resumo: `${videos.length} criativo(s): ${videos.map((v: { rotulo: string }) => v.rotulo).join(', ')}`,
      gestor: null, quem: String(quem), quando,
    });
    const avisou = await avisarGrupo(texto);

    return NextResponse.json({ ok: true, campaignId: r.campaignId, nome, anuncios: r.anuncios, ativar, avisouGrupo: avisou });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 400 });
  }
}
