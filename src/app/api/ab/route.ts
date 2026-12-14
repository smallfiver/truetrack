import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/supabase';
import { d1Query } from '@/lib/d1';

// Testes A/B que rodam no Worker (/ab/<slug>): o Worker sorteia e guarda
// visitante -> versão; aqui juntamos com as vendas (purchases.tsid).
const WORKER = (process.env.TRACKING_WORKER_URL || 'https://track.seudominio.com').replace(/\/+$/, '');

function slugify(s: string) {
  return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 32) || 'teste';
}

// Chance da melhor versão ser realmente melhor que a outra (z-test de duas proporções).
function confidence(c1: number, n1: number, c2: number, n2: number) {
  if (n1 < 1 || n2 < 1) return 0;
  const p1 = c1 / n1, p2 = c2 / n2, p = (c1 + c2) / (n1 + n2);
  const se = Math.sqrt(p * (1 - p) * (1 / n1 + 1 / n2));
  if (!se) return 0;
  const z = Math.abs(p1 - p2) / se;
  // CDF normal (aprox. Abramowitz-Stegun)
  const t = 1 / (1 + 0.2316419 * z);
  const d = 0.3989423 * Math.exp((-z * z) / 2);
  const cdf = 1 - d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))));
  return Math.round(cdf * 100);
}

export async function GET(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const tests = await d1Query('SELECT * FROM upfiy_ab_tests ORDER BY created_at DESC');
  const out = [];
  for (const t of tests) {
    const [visits, sales] = await Promise.all([
      d1Query('SELECT variant, SUM(n) AS n FROM upfiy_ab_visits WHERE slug = ? GROUP BY variant', [t.slug]),
      d1Query(
        `SELECT a.variant, COUNT(p.id) AS n, COALESCE(SUM(__BRL_P__), 0) AS v
         FROM upfiy_ab_assign a JOIN purchases p ON p.tsid = a.tsid
         WHERE a.slug = ? AND p.event_name = 'purchase' AND p.created_at >= a.created_at
         GROUP BY a.variant`,
        [t.slug]
      ),
    ]);
    let variants: any[] = [];
    try {
      variants = JSON.parse(t.variants || '[]');
    } catch {}
    const rows = variants.map((v) => {
      const n = Number(visits.find((x) => x.variant === v.key)?.n || 0);
      const s = sales.find((x) => x.variant === v.key);
      const conv = Number(s?.n || 0);
      const rev = Number(s?.v || 0);
      return { ...v, visitors: n, sales: conv, revenue: rev, rate: n ? (conv / n) * 100 : 0, rpv: n ? rev / n : 0 };
    });
    const ranked = [...rows].sort((a, b) => b.rpv - a.rpv);
    const best = ranked[0];
    const second = ranked[1];
    const conf = best && second ? confidence(best.sales, best.visitors, second.sales, second.visitors) : 0;
    const enough = rows.every((r) => r.visitors >= 100) && rows.reduce((a, r) => a + r.sales, 0) >= 10;
    out.push({ ...t, variants: rows, link: `${WORKER}/ab/${t.slug}`, leader: best?.key ?? null, confidence: conf, enough });
  }
  return NextResponse.json({ tests: out });
}

// POST { name, kind, variants: [{url, weight}] }
export async function POST(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const b = await request.json().catch(() => ({}));
  const vs = (Array.isArray(b.variants) ? b.variants : [])
    .map((v: any) => ({ url: String(v.url || '').trim(), weight: Math.max(0, Number(v.weight) || 0), label: String(v.label || '').slice(0, 60) }))
    .filter((v: any) => /^https?:\/\/[^\s]+\.[^\s]+/.test(v.url))
    .slice(0, 4)
    .map((v: any, i: number) => ({ key: 'ABCD'[i], ...v }));
  if (!b.name || vs.length < 2) return NextResponse.json({ error: 'Dê um nome e pelo menos 2 versões com URL (https://...)' }, { status: 400 });
  let slug = slugify(b.name);
  const exists = await d1Query('SELECT 1 FROM upfiy_ab_tests WHERE slug = ?', [slug]);
  if (exists.length) slug = `${slug}-${Date.now().toString(36).slice(-4)}`;
  await d1Query('INSERT INTO upfiy_ab_tests (slug, name, kind, status, variants) VALUES (?, ?, ?, ?, ?)', [
    slug, String(b.name).slice(0, 80), b.kind || 'checkout', 'ativo', JSON.stringify(vs),
  ]);
  return NextResponse.json({ ok: true, slug, link: `${WORKER}/ab/${slug}` });
}

// PATCH { slug, status?: 'ativo'|'pausado'|'encerrado', winner? }
export async function PATCH(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const b = await request.json().catch(() => ({}));
  const status = ['ativo', 'pausado', 'encerrado'].includes(b.status) ? b.status : null;
  const winner = /^[A-D]$/.test(b.winner || '') ? b.winner : null;
  await d1Query(
    `UPDATE upfiy_ab_tests SET status = COALESCE(?, status), winner = COALESCE(?, winner),
            ended_at = CASE WHEN ? = 'encerrado' THEN CURRENT_TIMESTAMP ELSE ended_at END WHERE slug = ?`,
    [status, winner, status, b.slug]
  );
  return NextResponse.json({ ok: true });
}
