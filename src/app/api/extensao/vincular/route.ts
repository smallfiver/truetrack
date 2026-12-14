import { NextRequest, NextResponse } from 'next/server';
import { d1Query } from '@/lib/d1';
import { listarProdutos } from '@/lib/produtos';
import { extensaoAutorizada } from '@/lib/extensao';

/**
 * A extensão chama isto logo depois do Google devolver "Conta(s) conectada(s)": liga as contas daquele login ao produto
 * (e ao gestor, se escolhido). Regra de segurança: só mexe em conta que ainda NÃO tem produto — conta que já estava ligada
 * a outro produto não é alterada (trocar o produto de uma conta que roda mexeria nas métricas dos dashboards).
 * POST { email, produto, gestor_id? }
 */
export async function POST(request: NextRequest) {
  if (!(await extensaoAutorizada(request))) return NextResponse.json({ error: 'Token inválido.' }, { status: 401 });
  const b = await request.json().catch(() => ({}));
  const email = String(b.email || '').trim().toLowerCase();
  const produto = String(b.produto || '').trim();
  const gestorId = b.gestor_id == null || b.gestor_id === '' ? null : Number(b.gestor_id);
  if (!email || !produto) return NextResponse.json({ error: 'Faltou e-mail ou produto.' }, { status: 400 });

  const prods = await listarProdutos(false);
  if (!prods.some((p) => p.name === produto)) return NextResponse.json({ error: 'Produto não existe.' }, { status: 400 });
  if (gestorId != null) {
    const g = await d1Query('SELECT id FROM upfiy_gestores WHERE id = ?', [gestorId]);
    if (!g.length) return NextResponse.json({ error: 'Gestor não existe.' }, { status: 400 });
  }

  const contas = await d1Query('SELECT id, customer_id, label, products, gestor_id FROM google_ads_accounts WHERE lower(google_email) = ?', [email]);
  if (!contas.length) return NextResponse.json({ error: `Nenhuma conta do login ${email} no painel.` }, { status: 404 });

  const vinculadas: { customer_id: string; label: string }[] = [];
  let ignoradas = 0;
  for (const c of contas) {
    let lista: string[] = [];
    try { lista = JSON.parse(c.products || '[]'); } catch { lista = []; }
    if (lista.length) { ignoradas++; continue; }   // já tem produto: não mexe
    await d1Query('UPDATE google_ads_accounts SET products = ?, gestor_id = COALESCE(gestor_id, ?), updated_at = CURRENT_TIMESTAMP WHERE id = ?', [JSON.stringify([produto]), gestorId, c.id]);
    vinculadas.push({ customer_id: String(c.customer_id), label: String(c.label || c.customer_id) });
  }
  return NextResponse.json({ ok: true, vinculadas, ignoradas });
}
