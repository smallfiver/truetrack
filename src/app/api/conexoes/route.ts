import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/supabase';
import { d1Query } from '@/lib/d1';
import { listarProdutos, produtoDoHost } from '@/lib/produtos';
import { criarResolvedorDeProduto } from '@/lib/google-ads-d1';

// CONEXÕES — o que está de fato ligado ao painel, e o que falta.
//
// O painel só mostra o que chega até ele. São 4 ligações, cada uma com seu dono:
//   plataforma de pagamento → webhook   (por CONTA da plataforma, não por produto)
//   produto                 → identificadores (código do checkout, domínios)
//   página                  → script de rastreamento (por domínio)
//   conta Google Ads        → login + ação de conversão (por conta)
// Tudo aqui é medido no que REALMENTE chegou no banco — nada de "configurado".

type Nivel = 'verde' | 'amarelo' | 'vermelho' | 'cinza';

const PLATAFORMAS: { id: string; nome: string; chaves?: string[]; emUso: boolean }[] = [
  { id: 'kirvano', nome: 'Kirvano', emUso: true },
  { id: 'perfectpay', nome: 'PerfectPay', emUso: true },
  { id: 'kiwify', nome: 'Kiwify', emUso: true },
  { id: 'stripe', nome: 'Stripe', chaves: ['STRIPE_SECRET_KEY', 'STRIPE_WEBHOOK_SECRET'], emUso: true },
  { id: 'whop', nome: 'Whop', chaves: ['WHOP_WEBHOOK_TOKEN'], emUso: true },
  { id: 'pag3b', nome: '3B Pagamentos', chaves: ['PAG3B_WEBHOOK_SECRET'], emUso: true },
  { id: 'hotmart', nome: 'Hotmart', emUso: false },
  { id: 'monetizze', nome: 'Monetizze', emUso: false },
  { id: 'braip', nome: 'Braip', emUso: false },
  { id: 'eduzz', nome: 'Eduzz', emUso: false },
  { id: 'cartpanda', nome: 'CartPanda', emUso: false },
];

function horasDesde(sqliteUtc: string | null | undefined): number | null {
  if (!sqliteUtc) return null;
  const t = new Date(String(sqliteUtc).replace(' ', 'T') + 'Z').getTime();
  return Number.isFinite(t) ? (Date.now() - t) / 3_600_000 : null;
}
function haQuanto(h: number | null): string {
  if (h == null) return 'nunca';
  if (h < 1) return 'há menos de 1 hora';
  if (h < 48) return `há ${Math.round(h)} h`;
  return `há ${Math.round(h / 24)} dias`;
}

export async function GET(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  try {
    const [porPlataforma, tipos30, kv, produtos, vendasProduto, funil7, gasto7, resolvedor, contas, semContaRows] = await Promise.all([
      d1Query(
        `SELECT LOWER(platform) AS p, COUNT(*) AS linhas, MAX(created_at) AS ultimo_evento,
                MAX(CASE WHEN event_name = 'purchase' THEN created_at END) AS ultima_venda,
                SUM(CASE WHEN event_name = 'purchase' AND created_at >= datetime('now','-7 days') THEN 1 ELSE 0 END) AS vendas7,
                SUM(CASE WHEN event_name = 'purchase' AND created_at >= datetime('now','-30 days') THEN 1 ELSE 0 END) AS vendas30
         FROM purchases GROUP BY LOWER(platform)`
      ),
      d1Query(
        `SELECT LOWER(platform) AS p, COUNT(DISTINCT event_name) AS tipos FROM purchases
         WHERE created_at >= datetime('now','-30 days') GROUP BY LOWER(platform)`
      ),
      d1Query(
        `SELECT key, value FROM kv_config WHERE key IN
         ('STRIPE_SECRET_KEY','STRIPE_WEBHOOK_SECRET','WHOP_WEBHOOK_TOKEN','PAG3B_WEBHOOK_SECRET','WORKER_URL','CAMP_PROD_SEM_DONO','ADS_SCOPE_STATUS')`
      ),
      listarProdutos(),
      d1Query(
        `SELECT product_name AS pn, LOWER(platform) AS p, COUNT(*) AS n30, MAX(created_at) AS ultima,
                SUM(CASE WHEN created_at >= datetime('now','-7 days') THEN 1 ELSE 0 END) AS n7
         FROM purchases WHERE event_name = 'purchase' AND created_at >= datetime('now','-30 days')
         GROUP BY product_name, LOWER(platform)`
      ),
      d1Query(`SELECT hostname, SUM(visitors) AS v, SUM(checkouts) AS c FROM upfiy_page_funnel WHERE date >= date('now','-7 days') GROUP BY hostname`),
      d1Query(
        `SELECT customer_id, campaign_id, SUM(cost) AS gasto30,
                SUM(CASE WHEN date >= date('now','-7 days') THEN cost ELSE 0 END) AS gasto
         FROM upfiy_campaign_daily WHERE date >= date('now','-30 days') GROUP BY customer_id, campaign_id`
      ),
      criarResolvedorDeProduto(),
      d1Query(
        `SELECT a.customer_id, a.label, COALESCE(a.conversion_action_id,'') AS acao, s.account_status AS status
         FROM google_ads_accounts a LEFT JOIN ads_account_status s ON s.customer_id = a.customer_id
         WHERE a.enabled = 1 AND a.refresh_token IS NOT NULL`
      ),
      // Vendas de campanhas cuja conta NÃO está conectada: o nome da conta vem na UTM (utm_source).
      d1Query(
        `SELECT COALESCE(NULLIF(p.utm_source,''),'(sem utm_source)') AS origem, COUNT(*) AS n
         FROM purchases p LEFT JOIN upfiy_campaign_meta m ON m.campaign_id = p.utm_campaign
         WHERE p.event_name = 'purchase' AND p.created_at >= datetime('now','-7 days')
           AND COALESCE(p.utm_campaign,'') != '' AND m.customer_id IS NULL
         GROUP BY origem ORDER BY n DESC LIMIT 40`
      ),
    ]);

    const kvMap = new Map(kv.map((r) => [String(r.key), String(r.value || '')]));
    const base = (kvMap.get('WORKER_URL') || (process.env.TRACKING_WORKER_URL || 'https://track.seudominio.com')).replace(/\/+$/, '');
    const tipoMap = new Map(tipos30.map((r) => [String(r.p), Number(r.tipos) || 0]));
    const platMap = new Map(porPlataforma.map((r) => [String(r.p), r]));

    // ── 1) Plataformas de pagamento ─────────────────────────────────────────
    const plataformas = PLATAFORMAS.map((pl) => {
      const r = platMap.get(pl.id);
      const linhas = Number(r?.linhas) || 0;
      const hEvento = horasDesde(r?.ultimo_evento);
      const tipos = tipoMap.get(pl.id) || 0;
      const faltamChaves = (pl.chaves || []).filter((k) => !kvMap.get(k));
      let url = `${base}/webhook/${pl.id}`;
      if (pl.id === 'whop' && kvMap.get('WHOP_WEBHOOK_TOKEN')) url += `?token=${encodeURIComponent(kvMap.get('WHOP_WEBHOOK_TOKEN')!)}`;

      let nivel: Nivel; let veredito: string; let acao: string | null = null;
      if (faltamChaves.length) {
        nivel = pl.emUso ? 'vermelho' : 'cinza';
        veredito = 'Falta colar a chave desta plataforma no painel.';
        acao = 'Cole a chave no quadro abaixo; depois cadastre a URL do webhook na plataforma.';
      } else if (!linhas) {
        nivel = pl.emUso ? 'vermelho' : 'cinza';
        veredito = pl.emUso ? 'Nunca recebemos nenhum evento desta plataforma.' : 'Sem uso.';
        if (pl.emUso) acao = 'Cadastre a URL do webhook na plataforma e marque TODOS os eventos.';
      } else if (linhas <= 10 && (hEvento ?? 999) > 168) {
        nivel = 'vermelho';
        veredito = `Só ${linhas} evento(s) no histórico, o último ${haQuanto(hEvento)} — parece só um teste.`;
        acao = 'Cadastre a URL do webhook na conta de produção e marque TODOS os eventos.';
      } else if ((hEvento ?? 999) <= 48) {
        if (tipos <= 1) {
          nivel = 'amarelo';
          veredito = `Recebendo (${haQuanto(hEvento)}), mas só chega UM tipo de evento.`;
          acao = 'Marque TODOS os eventos no webhook (pix gerado, recusado, abandono, reembolso) — sem isso não há recuperação nem reembolso no painel.';
        } else if ((Number(r?.vendas30) || 0) >= 40 && (Number(r?.vendas7) || 0) < ((Number(r?.vendas30) || 0) * 7 / 30) * 0.4) {
          nivel = 'amarelo';
          veredito = `Ligada (último evento ${haQuanto(hEvento)}), mas as vendas caíram: ${Number(r?.vendas7) || 0} em 7 dias contra ${Number(r?.vendas30) || 0} em 30.`;
          acao = 'O webhook está vivo; a queda é de venda. Veja os produtos desta plataforma abaixo.';
        } else { nivel = 'verde'; veredito = `Recebendo normalmente — último evento ${haQuanto(hEvento)}.`; }
      } else if ((hEvento ?? 999) <= 168) {
        nivel = 'amarelo';
        veredito = `Parou de chegar evento ${haQuanto(hEvento)}.`;
        acao = 'Confira na plataforma se o webhook continua ativo e sem erro de entrega.';
      } else {
        nivel = 'vermelho';
        veredito = `Parada — último evento ${haQuanto(hEvento)}.`;
        acao = 'Recadastre a URL do webhook na plataforma.';
      }
      return {
        id: pl.id, nome: pl.nome, emUso: pl.emUso, url, nivel, veredito, acao,
        precisaChave: !!pl.chaves, faltamChaves,
        ultimoEvento: r?.ultimo_evento || null, ultimaVenda: r?.ultima_venda || null,
        vendas7: Number(r?.vendas7) || 0, vendas30: Number(r?.vendas30) || 0, tiposEvento30: tipos,
      };
    });

    // ── 2) Produtos ─────────────────────────────────────────────────────────
    const visitas = new Map<string, { v: number; c: number }>();
    for (const f of funil7) {
      const dono = produtoDoHost(String(f.hostname), produtos);
      if (!dono) continue;
      const cur = visitas.get(dono.name) || { v: 0, c: 0 };
      cur.v += Number(f.v) || 0; cur.c += Number(f.c) || 0;
      visitas.set(dono.name, cur);
    }
    const gastoProd = new Map<string, { gasto: number; gasto30: number; campanhas: number }>();
    for (const g of gasto7) {
      const nome = resolvedor.produtoDe(String(g.customer_id), String(g.campaign_id));
      if (!nome) continue;
      const cur = gastoProd.get(nome) || { gasto: 0, gasto30: 0, campanhas: 0 };
      cur.gasto += Number(g.gasto) || 0; cur.gasto30 += Number(g.gasto30) || 0; cur.campanhas += 1;
      gastoProd.set(nome, cur);
    }
    const nomes = new Set(produtos.map((p) => p.name));
    const prodLinhas = produtos.map((p) => {
      const vs = vendasProduto.filter((v) => v.pn === p.name);
      const n7 = vs.reduce((s, v) => s + (Number(v.n7) || 0), 0);
      const n30 = vs.reduce((s, v) => s + (Number(v.n30) || 0), 0);
      const ultima = vs.map((v) => String(v.ultima || '')).sort().pop() || null;
      const vis = visitas.get(p.name) || { v: 0, c: 0 };
      const g = gastoProd.get(p.name) || { gasto: 0, gasto30: 0, campanhas: 0 };
      // ritmo esperado em 7 dias, pelo que vendeu em 30
      const esperado7 = (n30 * 7) / 30;
      const dominios = p.tokens.filter((t) => t.type === 'domain').length;
      const checkouts = p.tokens.filter((t) => t.type === 'checkout').length;

      let nivel: Nivel; let veredito: string; let acao: string | null = null;
      if (n30 === 0 && g.gasto30 > 200) {
        nivel = 'vermelho';
        veredito = `Gastou R$ ${Math.round(g.gasto30).toLocaleString('pt-BR')} em anúncio nos últimos 30 dias e NENHUMA venda foi registrada.`;
        acao = 'Ou a plataforma onde ele vende não manda webhook para o painel, ou o código do checkout dele não está cadastrado no produto.';
      } else if (n7 > 0 && esperado7 >= 10 && n7 < esperado7 * 0.3) {
        nivel = 'amarelo';
        veredito = `Queda forte: ${n7} venda(s) em 7 dias, contra um ritmo de ~${Math.round(esperado7)} (${n30} em 30 dias). Última ${haQuanto(horasDesde(ultima))}.`;
        acao = 'Confira se as campanhas deste produto continuam no ar e se a conta não caiu.';
      } else if (n7 > 0) { nivel = 'verde'; veredito = `${n7} venda(s) em 7 dias — última ${haQuanto(horasDesde(ultima))}.`; }
      else if (g.gasto > 50 || vis.c > 10) {
        nivel = 'vermelho';
        veredito = `Tem tráfego (${vis.v} visitantes, ${vis.c} checkouts${g.gasto > 0 ? `, R$ ${Math.round(g.gasto)} de anúncio` : ''}) e NENHUMA venda registrada em 7 dias.`;
        acao = 'A plataforma onde este produto vende provavelmente não está enviando webhook. Confira o quadro de plataformas acima.';
      } else if (n30 > 0) { nivel = 'amarelo'; veredito = `Sem venda em 7 dias (${n30} em 30 dias).`; }
      else { nivel = 'cinza'; veredito = 'Sem tráfego e sem venda — parado.'; }
      if (p.kind === 'front' && !dominios && nivel !== 'cinza') acao = acao || 'Sem nenhum domínio cadastrado: o funil por página deste produto fica vazio.';

      return {
        name: p.name, label: p.label, kind: p.kind, nivel, veredito, acao,
        vendas7: n7, vendas30: n30, ultimaVenda: ultima,
        plataformas: [...new Set(vs.map((v) => String(v.p)))],
        dominios, checkouts, visitantes7: vis.v, checkouts7: vis.c,
        gasto7: g.gasto, gasto30: g.gasto30, campanhas: g.campanhas,
      };
    });
    const ordem: Record<Nivel, number> = { vermelho: 0, amarelo: 1, verde: 2, cinza: 3 };
    prodLinhas.sort((a, b) => ordem[a.nivel] - ordem[b.nivel] || b.vendas30 - a.vendas30);

    const semProduto = vendasProduto
      .filter((v) => !nomes.has(String(v.pn)))
      .reduce((m, v) => m.set(String(v.pn || '(sem nome)'), (m.get(String(v.pn || '(sem nome)')) || 0) + (Number(v.n30) || 0)), new Map<string, number>());

    // ── 3) Contas Google Ads ────────────────────────────────────────────────
    const mortas = new Set(['SUSPENDED', 'CANCELED', 'CLOSED']);
    const vivas = contas.filter((c) => !mortas.has(String(c.status || '')));
    const semAcao = vivas.filter((c) => !c.acao).map((c) => String(c.label || c.customer_id));
    // utm_source = "<CONTA>-<resto>" no padrão de UTM do painel: agrupa pelo prefixo da conta.
    const porConta = new Map<string, number>();
    for (const r of semContaRows) {
      const origem = String(r.origem);
      const conta = (origem.match(/^[A-Za-z]{1,4}-?\d{1,4}/)?.[0] || origem).toUpperCase();
      porConta.set(conta, (porConta.get(conta) || 0) + (Number(r.n) || 0));
    }

    let dominiosSemProduto: [string, number][] = [];
    try { dominiosSemProduto = JSON.parse(kvMap.get('CAMP_PROD_SEM_DONO') || '[]'); } catch { dominiosSemProduto = []; }

    return NextResponse.json({
      plataformas,
      produtos: prodLinhas,
      semProduto: [...semProduto.entries()].map(([nome, vendas30]) => ({ nome, vendas30 })).sort((a, b) => b.vendas30 - a.vendas30),
      dominiosSemProduto: dominiosSemProduto.map(([dominio, campanhas]) => ({ dominio, campanhas })),
      contas: {
        conectadas: contas.length, vivas: vivas.length, suspensas: contas.length - vivas.length, semAcao,
        vendasSemConta7: [...porConta.entries()].map(([conta, vendas]) => ({ conta, vendas })).sort((a, b) => b.vendas - a.vendas).slice(0, 8),
      },
      resumo: {
        plataformasOk: plataformas.filter((p) => p.emUso && p.nivel === 'verde').length,
        plataformasEmUso: plataformas.filter((p) => p.emUso).length,
        produtosComProblema: prodLinhas.filter((p) => p.nivel === 'vermelho').length,
      },
    });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
