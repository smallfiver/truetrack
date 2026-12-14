import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/supabase';
import { d1Query } from '@/lib/d1';
import { cacheGet, cacheSet } from '@/lib/cache';
import { acharProduto, lerProduto, filtroHostSQL, hostsDoProduto, eventosDesdeSQL } from '@/lib/produtos';

// "Pixel" do produto = o que o GTM/Worker dele gravou de verdade nos últimos 7 dias, por evento.
// Eventos de página (landing, initiate_checkout) vêm do script nas páginas do produto; os de venda
// (purchase, pix_generated, abandoned_checkout…) vêm do webhook e são gravados com o mesmo hostname.
const ROTULO: Record<string, string> = {
  landing: 'Visita na página', initiate_checkout: 'Clique no checkout', abandoned_checkout: 'Checkout abandonado',
  pix_generated: 'Pix gerado', purchase: 'Compra aprovada', canceled: 'Cancelado', payment_refused: 'Pagamento recusado',
  refund: 'Reembolso', chargeback: 'Chargeback', lead: 'Lead', upsell: 'Upsell', order_bump: 'Order bump',
};
const ORDEM = Object.keys(ROTULO);

export async function GET(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const produto = await acharProduto(lerProduto(new URL(request.url).searchParams));
  if (!produto) return NextResponse.json({ error: 'Produto não encontrado.' }, { status: 404 });

  const key = `pixel:${user.id}:${request.url}`;
  const hit = cacheGet<any>(key, 30_000);
  if (hit) return NextResponse.json(hit);

  const f = filtroHostSQL(produto);
  const linhas = await d1Query(
    `SELECT event_name, COUNT(*) AS n, MAX(created_at) AS ultimo,
            SUM(CASE WHEN created_at >= datetime('now', '-1 day') THEN 1 ELSE 0 END) AS n24h
       FROM events WHERE ${eventosDesdeSQL('-7 days')} AND created_at >= datetime('now', '-7 days')${f.sql} GROUP BY 1`, // faixa de id: não lê o histórico inteiro do domínio
    f.params
  );
  const eventos = linhas
    .map((r) => ({ evento: String(r.event_name), rotulo: ROTULO[String(r.event_name)] || String(r.event_name), n7d: Number(r.n) || 0, n24h: Number(r.n24h) || 0, ultimo: r.ultimo ? String(r.ultimo) : null }))
    .sort((a, b) => (ORDEM.indexOf(a.evento) === -1 ? 99 : ORDEM.indexOf(a.evento)) - (ORDEM.indexOf(b.evento) === -1 ? 99 : ORDEM.indexOf(b.evento)));
  const visitas = eventos.find((e) => e.evento === 'landing');
  const payload = {
    produto: produto.name,
    dominios: hostsDoProduto(produto),
    // O pixel está "vivo" se houve visita nas últimas 24h; sem domínio cadastrado não há como saber.
    status: !hostsDoProduto(produto).length ? 'sem_dominio' : visitas && visitas.n24h > 0 ? 'ativo' : visitas ? 'parado' : 'sem_dados',
    eventos,
  };
  cacheSet(key, payload);
  return NextResponse.json(payload);
}
