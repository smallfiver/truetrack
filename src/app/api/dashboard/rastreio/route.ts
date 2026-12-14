import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/supabase';
import { d1Query } from '@/lib/d1';
import { lerPeriodo } from '@/lib/periodo';
import { limitesBrt } from '@/lib/vendas-unificadas';
import { lerProduto, filtroProdutoSQL } from '@/lib/produtos';

/**
 * SAÚDE DO RASTREIO — das vendas aprovadas do período, quantas chegaram sem clique (gclid/gbraid/wbraid/fbclid/ttclid),
 * sem UTM, sem tsid (o script TrueTrack não pegou a visita). Por produto e por página (hostname).
 * GET ?range=…&product_id=<nome>. Só lê o banco.
 */
const SEM_CLIQUE = `CASE WHEN COALESCE(gclid,'') = '' AND COALESCE(gbraid,'') = '' AND COALESCE(wbraid,'') = '' AND COALESCE(fbclid,'') = '' AND COALESCE(ttclid,'') = '' THEN 1 ELSE 0 END`;
const SEM_UTM = `CASE WHEN COALESCE(utm_source,'') = '' AND COALESCE(utm_campaign,'') = '' THEN 1 ELSE 0 END`;
const SEM_TSID = `CASE WHEN COALESCE(tsid,'') = '' THEN 1 ELSE 0 END`;

export async function GET(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const sp = new URL(request.url).searchParams;
  const periodo = lerPeriodo(sp, 7);
  const { desdeUtc, ateUtc } = limitesBrt(periodo.startDate, periodo.endDate);
  const f = filtroProdutoSQL(lerProduto(sp));
  const base = `FROM purchases WHERE event_name = 'purchase' AND created_at BETWEEN ? AND ?${f.sql}`;
  const params = [desdeUtc, ateUtc, ...f.params];
  const contar = (grupo: string, ordem: string, limite: number) => d1Query(
    `SELECT ${grupo} AS nome, COUNT(*) AS total, SUM(${SEM_CLIQUE}) AS sem_clique, SUM(${SEM_UTM}) AS sem_utm, SUM(${SEM_TSID}) AS sem_tsid
     ${base} GROUP BY 1 ORDER BY ${ordem} DESC LIMIT ${limite}`, params);
  try {
    const [produtos, paginas] = await Promise.all([
      contar(`COALESCE(NULLIF(product_name, ''), '(sem produto)')`, 'total', 60),
      contar(`COALESCE(NULLIF(hostname, ''), '(sem página)')`, 'sem_utm', 30),
    ]);
    const linha = (r: Record<string, unknown>) => ({
      nome: String(r.nome), total: Number(r.total) || 0, semClique: Number(r.sem_clique) || 0, semUtm: Number(r.sem_utm) || 0, semTsid: Number(r.sem_tsid) || 0,
    });
    const p = produtos.map(linha);
    const soma = (k: 'total' | 'semClique' | 'semUtm' | 'semTsid') => p.reduce((a, x) => a + x[k], 0);
    return NextResponse.json({
      periodo,
      total: soma('total'), semClique: soma('semClique'), semUtm: soma('semUtm'), semTsid: soma('semTsid'),
      semProduto: p.find((x) => x.nome === '(sem produto)')?.total ?? 0,
      produtos: p, paginas: paginas.map(linha),
    });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Erro ao ler as vendas.' }, { status: 500 });
  }
}
