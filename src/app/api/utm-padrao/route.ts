import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/supabase';
import { d1Query } from '@/lib/d1';
import { listLiveAccounts, gaqlForAccount, findConnectedAccount, applyTrackingTemplate } from '@/lib/google-ads-d1';

// Padrão de UTM da TrueTrack.
//
// Hoje a etiqueta está no "modelo de rastreamento" de CADA ANÚNCIO. Funciona, mas
// é frágil: anúncio novo que ninguém lembrar de configurar entra sem etiqueta e a
// venda chega sem origem. A solução é colocar o mesmo modelo na CAMPANHA: o Google
// dá preferência ao modelo do anúncio quando existe, então nada do que já está
// configurado muda — a campanha vira só a rede de proteção para anúncio novo.

const DEFAULT_TEMPLATE =
  '{lpurl}?utm_source={nome}&utm_campaign={campaignid}&utm_medium={adgroupid}&utm_content={creative}&utm_term={placement}::{keyword}&keyword={keyword}&device={device}&network={network}';

const REQUIRED = [
  { key: 'utm_source', why: 'de qual campanha veio (o nome que você lê)' },
  { key: 'utm_campaign={campaignid}', why: 'o número da campanha — é por ele que o painel casa a venda com o gasto' },
  { key: 'utm_medium={adgroupid}', why: 'de qual grupo de anúncios veio' },
  { key: 'utm_content={creative}', why: 'qual anúncio trouxe a venda' },
];

// "PF400 - PDG-07 | 28.08.2026 MAX" -> "PF400-PDG-07-28.08.2026-MAX"
function slug(name: string) {
  return (name || '')
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[|]/g, ' ').replace(/[^A-Za-z0-9.\-_ ]/g, '')
    .trim().replace(/[\s-]+/g, '-');
}
const build = (template: string, campaignName: string) => template.replace(/\{nome\}/g, slug(campaignName));
const missingParts = (t: string) => REQUIRED.filter((r) => !t.includes(r.key)).map((r) => r.key);

export async function GET(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const kv = await d1Query("SELECT value FROM kv_config WHERE key = 'UTM_PADRAO'");
  const template = String(kv[0]?.value || DEFAULT_TEMPLATE);
  const accounts = await listLiveAccounts();

  const results = await Promise.all(
    accounts.map(async (acc) => {
      try {
        // A etiqueta pode estar em 4 lugares. O Google usa o mais específico:
        // anúncio > grupo > campanha > conta.
        const [rows, custRows, adRows] = await Promise.all([
          gaqlForAccount(
            acc,
            `SELECT campaign.id, campaign.name, campaign.tracking_url_template, campaign.final_url_suffix, campaign.advertising_channel_type
             FROM campaign WHERE campaign.status = 'ENABLED'`
          ),
          gaqlForAccount(acc, 'SELECT customer.tracking_url_template, customer.final_url_suffix FROM customer'),
          gaqlForAccount(
            acc,
            `SELECT campaign.id, ad_group_ad.ad.id, ad_group_ad.ad.tracking_url_template FROM ad_group_ad
             WHERE ad_group_ad.status = 'ENABLED' AND campaign.status = 'ENABLED' LIMIT 500`
          ).catch(() => [] as Record<string, any>[]),
        ]);
        const accountTemplate = String(custRows[0]?.customer?.trackingUrlTemplate || '');
        const accountSuffix = String(custRows[0]?.customer?.finalUrlSuffix || '');

        // Por campanha: quantos anúncios têm etiqueta própria e quantos não têm.
        const perCampaign = new Map<string, { total: number; tagged: number; sample: string }>();
        for (const a of adRows) {
          const cid = String(a?.campaign?.id || '');
          const t = String(a?.adGroupAd?.ad?.trackingUrlTemplate || '');
          const cur = perCampaign.get(cid) || { total: 0, tagged: 0, sample: '' };
          cur.total += 1;
          if (t) { cur.tagged += 1; if (!cur.sample) cur.sample = t; }
          perCampaign.set(cid, cur);
        }

        const campaigns = rows.map((r) => {
          const cid = String(r.campaign?.id);
          const own = String(r.campaign?.trackingUrlTemplate || '');
          const ads = perCampaign.get(cid) || { total: 0, tagged: 0, sample: '' };
          const effective = own || ads.sample || accountTemplate;
          const where = ads.tagged > 0 && !own ? 'anúncio' : own ? 'campanha' : accountTemplate ? 'conta' : 'nenhum';
          return {
            id: cid, name: r.campaign?.name, type: r.campaign?.advertisingChannelType,
            template: effective, campaignTemplate: own, where,
            ads: ads.total, adsTagged: ads.tagged, adsUntagged: Math.max(0, ads.total - ads.tagged),
            suffix: String(r.campaign?.finalUrlSuffix || '') || accountSuffix,
            missing: missingParts(effective),
            protectedByCampaign: !!own,
            expected: build(template, r.campaign?.name || ''),
          };
        });
        return { account: acc.label, customerId: acc.customerId, campaigns, accountTemplate, error: null as string | null };
      } catch (err) {
        return { account: acc.label, customerId: acc.customerId, campaigns: [], accountTemplate: '', error: err instanceof Error ? err.message : String(err) };
      }
    })
  );

  const all = results.flatMap((r) => r.campaigns);
  return NextResponse.json({
    template, defaultTemplate: DEFAULT_TEMPLATE, required: REQUIRED,
    accounts: results,
    summary: {
      accounts: results.length, errors: results.filter((r) => r.error).length,
      campaigns: all.length,
      protectedCampaigns: all.filter((c) => c.protectedByCampaign).length,
      inAd: all.filter((c) => c.where === 'anúncio').length,
      none: all.filter((c) => c.where === 'nenhum').length,
      adsUntagged: all.reduce((a, c) => a + c.adsUntagged, 0),
      ads: all.reduce((a, c) => a + c.ads, 0),
      incomplete: all.filter((c) => c.template && c.missing.length > 0).length,
    },
  });
}

export async function POST(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const b = await request.json().catch(() => ({}));

  if (b.action === 'save_template') {
    const t = String(b.template || '').trim();
    if (!t.startsWith('{lpurl}')) return NextResponse.json({ error: 'O padrão precisa começar com {lpurl} — é o que o Google troca pelo link da sua página.' }, { status: 400 });
    if (!t.includes('utm_campaign={campaignid}')) return NextResponse.json({ error: 'O padrão precisa ter utm_campaign={campaignid} — é o que liga a venda à campanha.' }, { status: 400 });
    await d1Query('INSERT INTO kv_config (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', ['UTM_PADRAO', t]);
    return NextResponse.json({ ok: true });
  }

  if (b.action === 'apply') {
    const customerId = String(b.customer_id || '');
    const ids: string[] = Array.isArray(b.campaign_ids) ? b.campaign_ids.map(String) : [];
    if (!customerId || ids.length === 0) return NextResponse.json({ error: 'Escolha a conta e pelo menos uma campanha' }, { status: 400 });
    const acc = await findConnectedAccount(customerId);
    if (!acc) return NextResponse.json({ error: 'Conta não conectada' }, { status: 404 });
    const kv = await d1Query("SELECT value FROM kv_config WHERE key = 'UTM_PADRAO'");
    const template = String(kv[0]?.value || DEFAULT_TEMPLATE);

    const rows = await gaqlForAccount(acc, `SELECT campaign.id, campaign.name FROM campaign WHERE campaign.id IN (${ids.map((i) => Number(i)).join(',')})`);
    const ops = rows.map((r) => ({
      update: { resourceName: `customers/${customerId}/campaigns/${r.campaign.id}`, trackingUrlTemplate: build(template, r.campaign.name || '') },
      updateMask: 'tracking_url_template',
    }));
    if (ops.length === 0) return NextResponse.json({ error: 'Campanhas não encontradas' }, { status: 404 });
    try {
      await applyTrackingTemplate(acc, ops);
    } catch (err) {
      return NextResponse.json({ error: err instanceof Error ? err.message : String(err) }, { status: 400 });
    }
    return NextResponse.json({ ok: true, applied: ops.length });
  }

  return NextResponse.json({ error: 'Ação desconhecida' }, { status: 400 });
}
