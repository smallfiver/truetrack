import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/supabase';
import { d1Query } from '@/lib/d1';
import { cacheGet, cacheSet } from '@/lib/cache';
import { lerProduto } from '@/lib/produtos';
import { LIMITES_MIN, type Frescor } from '@/lib/frescor';

// FRESCOR — de quando é cada dado que as telas mostram. Só LEITURA no D1: nunca fala com o Google, GA4, VTurb nem IA.
// Duas consultas pequenas, em paralelo, e 20 s de cache: pode ser chamada por toda tela, o tempo todo.
//
// De onde vem cada horário:
//   - vendas ........ purchases.created_at da última linha (maior id) com event_name = 'purchase';
//   - gasto Google .. upfiy_campaign_daily NÃO tem coluna de horário. A melhor marca é kv_config 'SYNC_<conta>':
//                     o monitor grava essa chave (updated_at = agora) segundos antes de regravar o gasto da conta.
//                     Se a leitura do Google falhar depois de marcar, a marca fica alguns minutos adiantada (raro);
//   - contas ........ ads_account_status.checked_at.
// Filtros (sem consulta a mais): ?product_id=<produto> olha só as contas do produto (etiqueta na conta ou campanha ligada);
// ?conta=<customer_id> olha só uma conta.

const MORTA = new Set(['SUSPENDED', 'CANCELED', 'CLOSED']);
const iso = (v: unknown): string | null => (v ? String(v).slice(0, 19).replace(' ', 'T') + 'Z' : null);
const maior = (a: string | null, b: string | null) => (!a ? b : !b ? a : a > b ? a : b);

async function ler(produto: string | null, conta: string | null): Promise<Frescor> {
  const filtroVenda = produto ? ' AND product_name = ?' : '';
  const [tempos, contas] = await Promise.all([
    // ORDER BY id DESC LIMIT 1 anda pelo índice de trás para frente e lê uma linha só (MAX(created_at) lia todas as vendas).
    d1Query(
      `SELECT datetime('now') AS agora,
              (SELECT created_at FROM purchases WHERE event_name = 'purchase'${filtroVenda} ORDER BY id DESC LIMIT 1) AS ultima_venda,
              (SELECT created_at FROM purchases WHERE 1 = 1${filtroVenda} ORDER BY id DESC LIMIT 1) AS ultimo_aviso`,
      produto ? [produto, produto] : []
    ),
    d1Query(
      `SELECT a.customer_id, a.label, a.products, s.account_status, s.checked_at, k.updated_at AS gasto_em,
              ${produto ? '(SELECT 1 FROM upfiy_campaign_settings c WHERE c.customer_id = a.customer_id AND c.product_name = ? LIMIT 1)' : '0'} AS tem_campanha
       FROM google_ads_accounts a
       LEFT JOIN ads_account_status s ON s.customer_id = a.customer_id
       LEFT JOIN kv_config k ON k.key = 'SYNC_' || a.customer_id
       WHERE a.refresh_token IS NOT NULL AND a.enabled = 1`,
      produto ? [produto] : []
    ),
  ]);

  const agora = iso(tempos[0]?.agora) || new Date().toISOString().slice(0, 19) + 'Z';
  const alvo = produto ? produto.trim().toLowerCase() : null;
  const vistas = new Set<string>();
  const doFiltro = contas.filter((r) => {
    const id = String(r.customer_id);
    if (vistas.has(id)) return false; // a mesma conta pode estar conectada duas vezes
    vistas.add(id);
    if (conta && id !== conta) return false;
    if (!alvo) return true;
    if (Number(r.tem_campanha) === 1) return true;
    try {
      const tags = JSON.parse(String(r.products || '[]'));
      return Array.isArray(tags) && tags.some((t) => String(t).trim().toLowerCase() === alvo);
    } catch { return false; }
  });
  // Conta sem linha de status nunca foi lida pelo monitor: não tem gasto no painel, então não entra na idade (só é contada à parte).
  const lidas = doFiltro.filter((r) => r.account_status);
  const ativas = lidas.filter((r) => !MORTA.has(String(r.account_status)));

  const corte = new Date(Date.parse(agora) - LIMITES_MIN.contaAtrasada * 60_000).toISOString().slice(0, 19) + 'Z';
  let gastoEm: string | null = null;
  let contasEm: string | null = null;
  const atrasadas: string[] = [];
  for (const r of ativas) {
    const g = iso(r.gasto_em);
    gastoEm = maior(gastoEm, g);
    contasEm = maior(contasEm, iso(r.checked_at));
    if (!g || g < corte) atrasadas.push(String(r.label || r.customer_id));
  }

  return {
    agora,
    vendas: { ultimaVenda: iso(tempos[0]?.ultima_venda), ultimoAviso: iso(tempos[0]?.ultimo_aviso) },
    gasto: { em: gastoEm, contasAtivas: ativas.length, atrasadas: atrasadas.length, quais: atrasadas.slice(0, 5) },
    contas: { em: contasEm, total: doFiltro.length, ativas: ativas.length, nuncaLidas: doFiltro.length - lidas.length },
    filtro: { produto, conta },
  };
}

export async function GET(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const sp = new URL(request.url).searchParams;
  const produto = lerProduto(sp);
  const conta = (sp.get('conta') || '').replace(/\D/g, '') || null;
  // O dado é o mesmo para todo mundo do painel (não tem nada do usuário), então o cache é por filtro.
  const key = `frescor:${produto || ''}:${conta || ''}`;
  const hit = cacheGet<Frescor>(key, 20_000);
  if (hit) return NextResponse.json(hit);
  try {
    const dados = await ler(produto, conta);
    cacheSet(key, dados);
    return NextResponse.json(dados);
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : String(err) }, { status: 500 });
  }
}
