import { NextRequest, NextResponse } from 'next/server';
import { spawn } from 'child_process';
import { getUserFromRequest } from '@/lib/supabase';
import { acharProduto } from '@/lib/produtos';

// "Gerar script" (Integrações › UTMs): roda o tracking-setup-agent instalado na VPS pra ESTE produto —
// cria GA4 + GTM dedicados, publica e grava os mapas no D1. Demora 1–3 min; a resposta é a última linha
// JSON do script. Nada de segredo passa por aqui: a conta de serviço mora só na VPS.
//
// Com { stream: true } a resposta vem AO VIVO (SSE): cada linha que o gerador imprime vira uma etapa
// ("GA4 pronto", "publicando"...), pra tela de carregamento mostrar o que está acontecendo de verdade.
// SSE e não JSON por linha porque o Caddy da VPS só descarrega na hora o tipo text/event-stream.
export const maxDuration = 300;
const AGENT_DIR = process.env.TRACKING_AGENT_DIR || '/opt/tracking-agent';
const LIMITE_MS = 240_000;

// Linha impressa pelo gerador (scripts/gerar-produto.mjs e lib/gtm.mjs) → etapa da tela.
const ETAPAS: [RegExp, string][] = [
  [/→ Perfil/, 'preparando'],
  [/→ GA4/, 'ga4'],
  [/publicos criados/, 'ga4_ok'],
  [/→ GTM: configurando|container (criado|existente)/, 'gtm'],
  [/variaveis prontas|acionadores prontos/, 'gtm_base'],
  [/etapas do funil|retencao da VSL/, 'tags'],
  [/organizando em pastas/, 'pastas'],
  [/criando versao e publicando/, 'publicando'],
  [/Container publicado|nenhuma alteracao para publicar/, 'publicado'],
];

type Saida = { code: number | null; out: string; err: string };

function rodarGerador(args: string[], aoLer?: (linha: string) => void): Promise<Saida> {
  return new Promise((resolve) => {
    const p = spawn('node', args, { cwd: AGENT_DIR, env: { ...process.env, FORCE_COLOR: '0' } });
    let out = '', err = '', resto = '';
    p.stdout.on('data', (d) => {
      const txt = d.toString();
      out += txt;
      if (!aoLer) return;
      const partes = (resto + txt).split('\n');
      resto = partes.pop() || '';
      for (const l of partes) if (l.trim()) aoLer(l);
    });
    p.stderr.on('data', (d) => { err += d.toString(); });
    const t = setTimeout(() => { p.kill(); resolve({ code: null, out, err: err + '\ntempo esgotado (4 min)' }); }, LIMITE_MS);
    p.on('close', (code) => { clearTimeout(t); if (aoLer && resto.trim()) aoLer(resto); resolve({ code, out, err }); });
    p.on('error', (e) => { clearTimeout(t); resolve({ code: null, out, err: String(e.message) }); });
  });
}

function resultado(saida: Saida): { ok: true; r: any } | { ok: false; erro: string; log: string } {
  const ultima = saida.out.trim().split('\n').filter((l) => l.trim().startsWith('{')).pop();
  let r: any = null;
  try { r = ultima ? JSON.parse(ultima) : null; } catch { r = null; }
  if (!r || r.ok === false || saida.code !== 0) {
    const erro = r?.erro || saida.err.trim().split('\n').pop() || `o gerador saiu com código ${saida.code}`;
    return { ok: false, erro, log: (saida.out + '\n' + saida.err).slice(-2000) };
  }
  return { ok: true, r };
}

export async function POST(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const body = await request.json().catch(() => ({}));
  const produto = await acharProduto(String(body.product || ''));
  if (!produto) return NextResponse.json({ error: 'Produto não encontrado.' }, { status: 404 });
  if (produto.kind !== 'front') return NextResponse.json({ error: 'Bump/upsell/downsell usam o script do produto principal.' }, { status: 400 });
  const simular = body.simular === true;
  const args = ['scripts/gerar-produto.mjs', `--produto=${produto.name}`, '--json', ...(simular ? [] : ['--apply'])];

  if (body.stream !== true) {
    const saida = await rodarGerador(args);
    const res = resultado(saida);
    if (!res.ok) return NextResponse.json({ error: res.erro, log: res.log }, { status: 500 });
    return NextResponse.json({ ok: true, ...res.r, log: saida.out.slice(-2000) });
  }

  const enc = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const enviar = (ev: Record<string, unknown>) => {
        try { controller.enqueue(enc.encode(`data: ${JSON.stringify(ev)}\n\n`)); } catch { /* cliente saiu */ }
      };
      enviar({ tipo: 'etapa', etapa: 'preparando' });
      const saida = await rodarGerador(args, (linha) => {
        if (linha.trim().startsWith('{')) return; // a linha final JSON vira o evento "fim"
        const espera = linha.match(/aguardando (\d+)s/);
        if (espera) { enviar({ tipo: 'espera', segundos: Number(espera[1]) }); return; }
        const achou = ETAPAS.find(([re]) => re.test(linha));
        if (achou) enviar({ tipo: 'etapa', etapa: achou[1] });
      });
      const res = resultado(saida);
      if (res.ok) enviar({ tipo: 'fim', ...res.r });
      else enviar({ tipo: 'erro', erro: res.erro, log: res.log });
      try { controller.close(); } catch { /* já fechado */ }
    },
  });
  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      'X-Accel-Buffering': 'no',
    },
  });
}
