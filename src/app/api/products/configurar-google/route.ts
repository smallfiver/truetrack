import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/supabase';
import { d1Query } from '@/lib/d1';
import { acharProduto, lerProduto } from '@/lib/produtos';
import { listLiveAccounts, gaqlForAccount, applyTrackingTemplate } from '@/lib/google-ads-d1';
import { lerTagNativa, garantirTagNativa } from '@/lib/tag-nativa';
import { UTM_DEFAULT_TEMPLATE, utmBuild, utmCompleta } from '@/lib/utm-template';

// "Configurar Google Ads desta oferta" — 1 clique, nas contas ligadas ao produto (etiqueta ou campanha):
//   1. tag NATIVA de compra "PFxxx - AUTO" + meta personalizada "META COMPRA" onde falta (lib/tag-nativa.ts). A "TAG TrueTrack"
//      não é mais criada (decisão do dono, 16/11/2026); as que já existem ficam como estão.
//   2. modelo de UTM nas campanhas do produto que estão sem etiqueta completa
//   3. etiqueta conta ↔ produto onde só a campanha estava ligada
// GET monta o plano (só leitura). POST aplica o plano — a tela pede confirmação antes.
const lerTags = (v: unknown): string[] => { try { const l = JSON.parse(String(v || '[]')); return Array.isArray(l) ? l.map(String) : []; } catch { return []; } };

type Plano = {
  produto: string; template: string;
  contas: { accountId: number; customerId: string; nome: string; criarAcao: boolean; acaoAtual: string | null; etiquetar: boolean; campanhas: { id: string; nome: string; atual: string }[]; erro?: string; regra?: 'existente' | 'principal' | 'secundaria'; regraMotivo?: string }[];
};

async function montarPlano(nome: string, previa = false): Promise<Plano> {
  const [contas, ligadas, kv] = await Promise.all([
    listLiveAccounts(),
    d1Query('SELECT customer_id, campaign_id FROM upfiy_campaign_settings WHERE product_name = ?', [nome]),
    d1Query("SELECT value FROM kv_config WHERE key = 'UTM_PADRAO'"),
  ]);
  const template = String(kv[0]?.value || UTM_DEFAULT_TEMPLATE);
  const campPorConta = new Map<string, string[]>();
  for (const l of ligadas) campPorConta.set(String(l.customer_id), [...(campPorConta.get(String(l.customer_id)) || []), String(l.campaign_id)]);
  const alvo = (contas as any[]).filter((a) => lerTags(a.products).some((t) => t.toLowerCase() === nome.toLowerCase()) || campPorConta.has(a.customerId));

  const plano: Plano = { produto: nome, template, contas: [] };
  for (const acc of alvo) {
    const item: Plano['contas'][number] = {
      accountId: Number(acc.id), customerId: acc.customerId, nome: acc.label || acc.customerId,
      criarAcao: false, acaoAtual: null,
      etiquetar: !lerTags(acc.products).some((t) => t.toLowerCase() === nome.toLowerCase()), campanhas: [],
    };
    try {
      // tag nativa + META COMPRA: só leitura (2 consultas ao Google por conta)
      const s = await lerTagNativa(acc);
      item.criarAcao = !s.pronto;
      item.acaoAtual = s.pronto ? `${s.tagNome} · meta "${s.metaNome}"` : null;
      if (previa && item.criarAcao) {
        item.regra = s.tagNome ? 'existente' : 'principal';
        item.regraMotivo = s.tagNome
          ? `Tag nativa "${s.tagNome}" já existe: cria a meta "META COMPRA" só com ela, liga as campanhas ativas e desmarca as metas padrão de compra.`
          : 'Cria a tag nativa "PFxxx - AUTO" (principal) + meta "META COMPRA" só com ela, liga as campanhas ativas e desmarca as metas padrão de compra.';
      }
      const ids = campPorConta.get(acc.customerId) || [];
      if (ids.length) {
        const rows = await gaqlForAccount(acc, `SELECT campaign.id, campaign.name, campaign.tracking_url_template, campaign.status FROM campaign WHERE campaign.id IN (${ids.map(Number).join(',')}) AND campaign.status != 'REMOVED'`);
        for (const r of rows) {
          const atual = String(r.campaign?.trackingUrlTemplate || '');
          if (!utmCompleta(atual)) item.campanhas.push({ id: String(r.campaign.id), nome: String(r.campaign.name || ''), atual });
        }
      }
    } catch (e) { item.erro = e instanceof Error ? e.message : String(e); }
    plano.contas.push(item);
  }
  return plano;
}

export async function GET(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const produto = await acharProduto(lerProduto(new URL(request.url).searchParams));
  if (!produto) return NextResponse.json({ error: 'Produto não encontrado.' }, { status: 404 });
  return NextResponse.json(await montarPlano(produto.name, new URL(request.url).searchParams.get('previa') === '1'));
}

export async function POST(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const body = await request.json().catch(() => ({}));
  const produto = await acharProduto(String(body.product || ''));
  if (!produto) return NextResponse.json({ error: 'Produto não encontrado.' }, { status: 404 });
  const plano = await montarPlano(produto.name);
  const contas = await listLiveAccounts();
  const resultados: { conta: string; acao?: string; utm?: number; etiqueta?: boolean; erro?: string }[] = [];

  for (const c of plano.contas) {
    const acc: any = contas.find((a) => a.customerId === c.customerId);
    const r: (typeof resultados)[number] = { conta: c.nome };
    try {
      if (!acc) throw new Error('conta não conectada');
      if (c.criarAcao) {
        const g = await garantirTagNativa(acc);
        r.acao = g.motivo;
      }
      if (c.campanhas.length) {
        const ops = c.campanhas.map((k) => ({ update: { resourceName: `customers/${c.customerId}/campaigns/${k.id}`, trackingUrlTemplate: utmBuild(plano.template, k.nome) }, updateMask: 'tracking_url_template' }));
        await applyTrackingTemplate(acc, ops);
        r.utm = ops.length;
      }
      if (c.etiquetar) {
        const linha = await d1Query('SELECT id, products FROM google_ads_accounts WHERE customer_id = ? AND refresh_token IS NOT NULL LIMIT 1', [c.customerId]);
        if (linha[0]) {
          const tags = lerTags(linha[0].products).filter((t) => t.toLowerCase() !== produto.name.toLowerCase());
          await d1Query('UPDATE google_ads_accounts SET products = ? WHERE id = ?', [JSON.stringify([...tags, produto.name]), Number(linha[0].id)]);
          r.etiqueta = true;
        }
      }
    } catch (e) { r.erro = e instanceof Error ? e.message : String(e); }
    resultados.push(r);
  }
  return NextResponse.json({ ok: resultados.every((x) => !x.erro), resultados });
}
