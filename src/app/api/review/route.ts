import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/supabase';
import { d1Query } from '@/lib/d1';
import { askJson } from '@/lib/ai';
import { lookup } from 'node:dns/promises';

const SYSTEM = `Você é um especialista em políticas do Google Ads que revisa páginas e anúncios de infoprodutos de resposta direta ANTES de irem ao ar. O objetivo é evitar reprovação de anúncio e, principalmente, suspensão de conta por "Práticas comerciais inaceitáveis", "Deturpação/Conteúdo enganoso", "Clickbait/sensacionalismo", "Afirmações não confiáveis" e políticas de saúde.

Analise o texto da página e do anúncio e aponte, de forma prática:
- frases/elementos que violam ou arriscam violar política (cite o trecho exato);
- o que falta na página (política de privacidade, termos, contato, identificação do vendedor, preço claro, garantia) que o Google exige;
- promessas de resultado garantido, cura, dinheiro fácil, "milagre" como garantia, depoimentos com resultado extremo, contagem regressiva falsa, escassez falsa, uso de marcas/celebridades, imitação de notícia/site oficial;
- para cada problema, a CORREÇÃO sugerida (reescreva a frase de forma aprovável mantendo a força de venda).

Seja direto e em português. Responda SOMENTE com JSON:
{"score": 0-100 (risco: 0 = seguro, 100 = vai ser reprovado/suspender),
 "verdict": "pode subir" | "subir com ajustes" | "não subir",
 "issues": [{"severity":"alta"|"media"|"baixa","where":"página"|"anúncio","quote":"trecho","why":"política violada","fix":"como reescrever"}],
 "missing": ["item que falta na página"],
 "summary": "2 frases"}`;

function htmlToText(html: string) {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<(br|p|div|h\d|li|section)[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n\s*\n+/g, '\n')
    .trim();
}

// Só busca sites públicos: nada de localhost/IP interno (a VPS tem serviços em 127.0.0.1).
function isPublicHost(host: string) {
  const h = host.toLowerCase().replace(/^\[|\]$/g, '');
  if (h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.internal') || h.endsWith('.local')) return false;
  if (/^[\d.]+$/.test(h) || h.includes(':')) return false; // IP literal (v4/v6)
  return h.includes('.');
}

function isPrivateIp(ip: string) {
  if (ip.includes(':')) return ip === '::1' || /^f[cd]/i.test(ip) || /^fe80/i.test(ip) || ip.startsWith('::ffff:');
  const [x, y] = ip.split('.').map(Number);
  return x === 10 || x === 127 || x === 0 || (x === 169 && y === 254) || (x === 172 && y >= 16 && y <= 31) ||
    (x === 192 && y === 168) || (x === 100 && y >= 64 && y <= 127) || x >= 224;
}

async function fetchPublic(start: string) {
  let url = start;
  for (let i = 0; i < 4; i++) {
    const u = new URL(url);
    if (!['http:', 'https:'].includes(u.protocol) || !isPublicHost(u.hostname)) throw new Error('endereço não permitido');
    const addrs = await lookup(u.hostname, { all: true });
    if (addrs.some((a) => isPrivateIp(a.address))) throw new Error('endereço não permitido');
    const res = await fetch(u.toString(), {
      headers: { 'User-Agent': 'Mozilla/5.0 (Linux; Android 13) Mobile' },
      signal: AbortSignal.timeout(15000),
      redirect: 'manual',
    });
    const loc = res.headers.get('location');
    if (res.status >= 300 && res.status < 400 && loc) {
      url = new URL(loc, u).toString();
      continue;
    }
    return { host: u.hostname, html: await res.text() };
  }
  throw new Error('redirecionamentos demais');
}

// POST { url?, ad_text? } → revisão de política com IA + histórico do domínio.
export async function POST(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const b = await request.json().catch(() => ({}));
  const url = String(b.url || '').trim();
  const adText = String(b.ad_text || '').trim();
  if (!url && adText.length < 10) return NextResponse.json({ error: 'Informe a URL da página e/ou o texto do anúncio' }, { status: 400 });

  let pageText = '';
  let pageNote = '';
  let domain = '';
  if (url) {
    try {
      const page = await fetchPublic(url.startsWith('http') ? url : `https://${url}`);
      domain = page.host;
      const html = page.html;
      pageText = htmlToText(html).slice(0, 15000);
      if (pageText.length < 200) pageNote = 'A página tem pouco texto no HTML (pode ser montada por JavaScript, ex.: Lovable) — a revisão da página fica limitada; cole o texto da página no campo do anúncio se quiser uma análise completa.';
    } catch (err: any) {
      pageNote = `Não consegui abrir a página (${err.message}).`;
    }
  }

  // Histórico: esse domínio já teve reprovação ou estava em conta suspensa?
  let history: any[] = [];
  if (domain) {
    const root = domain.endsWith('lovable.app') ? domain : domain.split('.').slice(-2).join('.');
    history = await d1Query(
      `SELECT account_label, kind, policy_label, first_seen FROM ads_policy_events
       WHERE domain LIKE ? ORDER BY first_seen DESC LIMIT 10`,
      [`%${root}`]
    );
  }

  try {
    const out = await askJson<any>(
      SYSTEM,
      [url ? `URL: ${url}` : '', pageText ? `TEXTO DA PÁGINA:\n${pageText}` : '', adText ? `TEXTO DO ANÚNCIO / ROTEIRO:\n${adText.slice(0, 6000)}` : '']
        .filter(Boolean)
        .join('\n\n'),
      4000
    );
    return NextResponse.json({ ...out, pageNote, history });
  } catch (err: any) {
    if (err.message === 'NO_AI_KEY') return NextResponse.json({ error: 'NO_AI_KEY', history, pageNote }, { status: 400 });
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
