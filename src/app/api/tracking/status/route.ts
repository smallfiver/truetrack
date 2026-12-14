import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/supabase';
import { d1Query } from '@/lib/d1';
import { cacheGet, cacheSet } from '@/lib/cache';
import { acharProduto, lerProduto, filtroHostSQL, filtroProdutoSQL, eventosDesdeSQL } from '@/lib/produtos';

// Saúde do rastreamento, medida nos dados reais (não é checklist fixo):
// Worker no ar, eventos do site, webhooks por plataforma, captura de clique do
// Google, UTMs, produto identificado, vendas enviadas ao Google Ads, contas,
// monitor da VPS e tamanho do banco.

type Status = 'ok' | 'warning' | 'error' | 'pending';
type Item = {
  id: string;
  title: string;
  description: string;
  status: Status;
  severity: 'critical' | 'high' | 'medium' | 'low';
  impact: string;
  metric: string;
  guide: string[];
};

const pct = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 100) : 0);
const D1_LIMIT_BYTES = 10 * 1024 ** 3;

async function one(sql: string, params: any[] = []) {
  return (await d1Query(sql, params))[0] || {};
}

export async function GET(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const worker = (process.env.TRACKING_WORKER_URL || '').replace(/\/+$/, '');
  const items: Item[] = [];
  // Com ?product_id=: eventos pelos domínios do produto, vendas pelo nome, conversões pelas vendas dele.
  // Itens da empresa inteira (produto identificado, monitor, banco) saem — não têm versão por produto.
  const produto = await acharProduto(lerProduto(new URL(request.url).searchParams));
  const key = `tracking-status:${user.id}:${request.url}`;
  const hit = cacheGet<any>(key, 20_000);
  if (hit) return NextResponse.json(hit);
  const fHost = filtroHostSQL(produto);
  const fProd = filtroProdutoSQL(produto?.name ?? null);
  const fConv = produto
    ? { sql: ` AND transaction_id IN (SELECT transaction_id FROM purchases WHERE product_name = ? AND created_at >= datetime('now','-7 days'))`, params: [produto.name] }
    : { sql: '', params: [] as string[] };

  // 1. Worker no ar
  let workerOk = false;
  let workerDetail = 'sem resposta';
  try {
    const res = await fetch(`${worker}/health`, { cache: 'no-store', signal: AbortSignal.timeout(8000) });
    const body = await res.json().catch(() => ({}));
    workerOk = res.ok && body.ok !== false;
    workerDetail = workerOk ? 'respondendo' : `HTTP ${res.status}`;
  } catch (err: any) {
    workerDetail = err?.message || 'erro';
  }
  items.push({
    id: 'worker',
    title: 'Servidor de rastreamento no ar',
    description: 'O Worker recebe os eventos do site e os webhooks das plataformas de pagamento.',
    status: workerOk ? 'ok' : 'error',
    severity: 'critical',
    impact: 'Se cair, nenhuma venda nem visita é registrada.',
    metric: `${worker} · ${workerDetail}`,
    guide: workerOk ? [] : ['Abra o painel de tracking e rode "Salvar e rodar setup" para republicar o Worker.'],
  });

  // Por produto (filtro de domínio): começa pela faixa de id, senão o D1 lê o histórico inteiro do domínio (ver eventosDesdeSQL).
  // Sem produto fica como estava: aí a contagem já anda só no índice de data.
  const desde = (m: string) => (fHost.sql ? ` AND ${eventosDesdeSQL(m)}` : '');
  const [ev1h, ev24h, perPlatform, sales7, conv7, accounts, monitor, product7] = await Promise.all([
    one(`SELECT COUNT(*) AS n FROM events WHERE created_at >= datetime('now','-1 hour')${desde('-1 hour')}${fHost.sql}`, fHost.params),
    one(`SELECT COUNT(*) AS n FROM events WHERE created_at >= datetime('now','-24 hours')${desde('-24 hours')}${fHost.sql}`, fHost.params),
    d1Query(
      `SELECT platform, COUNT(*) AS n, MAX(created_at) AS last FROM purchases
       WHERE created_at >= datetime('now','-7 days')${fProd.sql} GROUP BY platform ORDER BY n DESC`,
      fProd.params
    ),
    one(
      `SELECT COUNT(*) AS total,
              SUM(CASE WHEN gclid IS NOT NULL OR gbraid IS NOT NULL OR wbraid IS NOT NULL THEN 1 ELSE 0 END) AS com_clique,
              SUM(CASE WHEN utm_campaign IS NOT NULL AND utm_campaign != '' THEN 1 ELSE 0 END) AS com_utm,
              SUM(CASE WHEN utm_source LIKE '%google%' OR gclid IS NOT NULL OR gbraid IS NOT NULL OR wbraid IS NOT NULL THEN 1 ELSE 0 END) AS do_google
       FROM purchases WHERE event_name = 'purchase' AND created_at >= datetime('now','-7 days')${fProd.sql}`,
      fProd.params
    ),
    one(
      `SELECT COUNT(*) AS total, SUM(CASE WHEN status = 'sent' THEN 1 ELSE 0 END) AS sent,
              SUM(CASE WHEN status = 'error' THEN 1 ELSE 0 END) AS errors
       FROM conversions_log WHERE destination = 'google_ads' AND created_at >= datetime('now','-7 days')${fConv.sql}`,
      fConv.params
    ),
    d1Query(
      `SELECT a.label, a.conversion_action_id, s.account_status FROM google_ads_accounts a
       LEFT JOIN ads_account_status s ON s.customer_id = a.customer_id
       WHERE a.refresh_token IS NOT NULL AND a.enabled = 1`
    ),
    one(`SELECT MAX(checked_at) AS last FROM ads_account_status`),
    one(
      `SELECT COUNT(*) AS total,
              SUM(CASE WHEN product_name IS NOT NULL AND product_name != '' AND product_name NOT LIKE 'unknown%' THEN 1 ELSE 0 END) AS com_produto
       FROM purchases WHERE event_name = 'purchase' AND created_at >= datetime('now','-7 days')`
    ),
  ]);

  // 2. Eventos do site (GTM → Worker)
  const e1 = Number(ev1h.n) || 0;
  const e24 = Number(ev24h.n) || 0;
  items.push({
    id: 'site_events',
    title: 'Eventos do site chegando',
    description: 'O GTM das páginas manda visita, clique no checkout e origem (gclid/UTM) para o Worker.',
    status: e1 > 0 ? 'ok' : e24 > 0 ? 'warning' : 'error',
    severity: 'critical',
    impact: 'Sem eles, a venda não é ligada ao anúncio que trouxe o cliente.',
    metric: `${e1.toLocaleString('pt-BR')} na última hora · ${e24.toLocaleString('pt-BR')} em 24h`,
    guide: e1 > 0 ? [] : ['Confira se o snippet do GTM está instalado nas páginas que estão recebendo tráfego agora.'],
  });

  // 3. Webhooks por plataforma
  const platforms = perPlatform.map((p) => `${p.platform}: ${p.n}`).join(' · ') || 'nenhum';
  items.push({
    id: 'webhooks',
    title: 'Webhooks das plataformas de pagamento',
    description: 'Cada venda, pix gerado, recusa ou reembolso chega do checkout direto no Worker.',
    status: perPlatform.length ? 'ok' : 'error',
    severity: 'critical',
    impact: 'É daqui que vem o faturamento do painel.',
    metric: `Últimos 7 dias → ${platforms}`,
    guide: perPlatform.length
      ? ['Produto novo? Cadastre o webhook dele apontando para a URL do Worker (aba Integrações → Webhooks).']
      : ['Nenhum webhook em 7 dias: configure na plataforma a URL da aba Integrações → Webhooks.'],
  });

  // 4. Captura de clique do Google nas vendas
  const total7 = Number(sales7.total) || 0;
  const clique = Number(sales7.com_clique) || 0;
  const google = Number(sales7.do_google) || 0;
  const pClique = pct(clique, google);
  items.push({
    id: 'gclid_capture',
    title: 'Clique do Google (gclid) nas vendas',
    description: 'Das vendas que vieram do Google, quantas trouxeram o ID do clique — sem ele a venda não pode ser enviada ao Google Ads.',
    status: google === 0 ? 'pending' : pClique >= 70 ? 'ok' : pClique >= 40 ? 'warning' : 'error',
    severity: 'critical',
    impact: 'Quanto maior, mais vendas o Google aprende e melhor ele otimiza.',
    metric: `${clique} de ${google} vendas do Google (${pClique}%) · ${total7} vendas no total em 7 dias`,
    guide:
      pClique >= 70
        ? []
        : [
            'Confirme que o domínio do checkout está cadastrado no painel de tracking (o link do checkout precisa sair com gclid/tsid).',
            'Em páginas com redirecionamento (pressel → oferta), o parâmetro gclid precisa ser repassado.',
          ],
  });

  // 5. UTMs
  const pUtm = pct(Number(sales7.com_utm) || 0, total7);
  items.push({
    id: 'utms',
    title: 'UTM de campanha nas vendas',
    description: 'Permite saber qual campanha e qual anúncio vendeu (tela UTMs & Origens e Campanhas).',
    status: total7 === 0 ? 'pending' : pUtm >= 70 ? 'ok' : pUtm >= 40 ? 'warning' : 'error',
    severity: 'high',
    impact: 'Sem UTM, a venda aparece como "(direct)" e não entra no ROAS da campanha.',
    metric: `${pUtm}% das vendas com utm_campaign`,
    guide: pUtm >= 70 ? [] : ['Use o modelo de UTM do Google da aba Integrações → UTMs no "Sufixo do URL final" das campanhas.'],
  });

  // 6. Produto identificado (não faz sentido dentro de um produto: ali toda venda já é dele)
  const pProd = pct(Number(product7.com_produto) || 0, Number(product7.total) || 0);
  if (!produto) items.push({
    id: 'product',
    title: 'Produto identificado em cada venda',
    description: 'O Worker reconhece o produto pelo checkout/código/domínio cadastrado no painel de tracking.',
    status: Number(product7.total) === 0 ? 'pending' : pProd >= 95 ? 'ok' : pProd >= 80 ? 'warning' : 'error',
    severity: 'high',
    impact: 'Venda sem produto não entra no Lucro por Produto.',
    metric: `${pProd}% das vendas com produto`,
    guide: pProd >= 95 ? [] : ['Cadastre o código/checkout do produto novo no painel de tracking (lista de produtos).'],
  });

  // 7. Vendas enviadas ao Google Ads
  const withAction = accounts.filter((a) => a.conversion_action_id).length;
  const sent = Number(conv7.sent) || 0;
  const errs = Number(conv7.errors) || 0;
  items.push({
    id: 'google_conversions',
    title: 'Vendas enviadas ao Google Ads',
    description: 'O Worker avisa o Google "esta venda veio deste clique" — é isso que faz o algoritmo aprender.',
    status: withAction === 0 ? 'error' : errs > sent ? 'warning' : sent > 0 ? 'ok' : 'warning',
    severity: 'critical',
    impact: 'Sem isso o Google otimiza no escuro (por clique/visita, não por venda).',
    metric: `${withAction} de ${accounts.length} contas configuradas · ${sent} enviadas e ${errs} com erro em 7 dias`,
    guide:
      withAction === accounts.length && sent > 0
        ? []
        : ['Integrações → Google Ads → em cada conta, escolha em "Enviar vendas para" ou crie a ação do tracking.'],
  });

  // 8. Contas do Google Ads
  const suspended = accounts.filter((a) => ['SUSPENDED', 'CANCELED', 'CLOSED'].includes(a.account_status));
  items.push({
    id: 'accounts',
    title: 'Contas do Google Ads conectadas',
    description: 'Contas autorizadas para leitura de gasto, edição de campanha e envio de conversões.',
    status: accounts.length === 0 ? 'error' : suspended.length === accounts.length ? 'error' : suspended.length ? 'warning' : 'ok',
    severity: 'high',
    impact: 'Conta desconectada = gasto fora do painel e ROAS errado.',
    metric: `${accounts.length} conectadas · ${suspended.length} suspensas${suspended.length ? ` (${suspended.map((a) => a.label).join(', ')})` : ''}`,
    guide: ['Para conectar mais contas: Integrações → Google Ads → Link AdsPower, e cole no perfil do Multilogin/AdsPower.'],
  });

  // 9. Monitor da VPS (empresa inteira)
  if (produto) {
    const doProduto = { items, produto: produto.name, checked_at: new Date().toISOString() };
    cacheSet(key, doProduto); // a versão por produto saía antes do cacheSet lá do fim e nunca ficava guardada (20 s, como a geral)
    return NextResponse.json(doProduto);
  }
  const lastCheck = monitor.last ? new Date(`${String(monitor.last).replace(' ', 'T')}Z`) : null;
  const minutes = lastCheck ? Math.round((Date.now() - lastCheck.getTime()) / 60000) : null;
  items.push({
    id: 'monitor',
    title: 'Monitor de contas (alertas no WhatsApp e no celular)',
    description: 'A cada 15 minutos confere conta suspensa, campanha pausada e vendas novas, e avisa.',
    status: minutes === null ? 'error' : minutes <= 35 ? 'ok' : minutes <= 120 ? 'warning' : 'error',
    severity: 'medium',
    impact: 'Sem ele, você só descobre a conta caída abrindo o painel.',
    metric: minutes === null ? 'nunca rodou' : `última checagem há ${minutes} min`,
    guide: minutes !== null && minutes <= 35 ? [] : ['Na VPS: systemctl status ads-monitor.timer'],
  });

  // 10. Tamanho do banco
  let dbStatus: Status = 'pending';
  let dbMetric = 'não foi possível ler';
  try {
    const res = await fetch(
      `https://api.cloudflare.com/client/v4/accounts/${process.env.CLOUDFLARE_ACCOUNT_ID}/d1/database/${process.env.CLOUDFLARE_D1_DATABASE_ID}`,
      { headers: { Authorization: `Bearer ${process.env.CLOUDFLARE_API_TOKEN}` }, cache: 'no-store' }
    );
    const body = await res.json();
    const bytes = Number(body?.result?.file_size || 0);
    const used = pct(bytes, D1_LIMIT_BYTES);
    dbStatus = used < 70 ? 'ok' : used < 90 ? 'warning' : 'error';
    dbMetric = `${(bytes / 1024 ** 3).toFixed(2)} GB de 10 GB (${used}%)`;
  } catch {
    // mantém "não foi possível ler"
  }
  items.push({
    id: 'database',
    title: 'Espaço do banco de dados',
    description: 'O banco (Cloudflare D1) tem limite de 10 GB; cheio, o rastreamento para de gravar.',
    status: dbStatus,
    severity: 'high',
    impact: 'Banco cheio = vendas perdidas sem aviso.',
    metric: dbMetric,
    guide: dbStatus === 'ok' ? [] : ['Desligue eventos de page_view/engajamento no painel de tracking ou limpe eventos antigos.'],
  });

  const payload = { items, checked_at: new Date().toISOString() };
  cacheSet(key, payload);
  return NextResponse.json(payload);
}
