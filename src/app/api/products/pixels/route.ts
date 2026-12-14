import { NextRequest, NextResponse } from 'next/server';
import { randomBytes } from 'crypto';
import { getUserFromRequest } from '@/lib/supabase';
import { d1Query } from '@/lib/d1';
import { acharProduto, lerProduto } from '@/lib/produtos';

// Pixels do produto ("Adicionar Pixel", formato da UTMify). Tudo numa linha só do kv_config, PRODUCT_PIXELS =
// { "<produto>": [pixel, ...] }, que o Worker lê (cache de 60 s): IDs e regras vão para o /t.js?k=, o token fica no
// servidor para a API de Conversões (Meta) e a Events API (TikTok). O token nunca volta inteiro para a tela.
const CHAVE_KV = 'PRODUCT_PIXELS';
const TIPOS = ['meta', 'tiktok', 'kwai', 'taboola'] as const;
const ID_RE: Record<string, RegExp> = { meta: /^\d{5,20}$/, tiktok: /^[A-Z0-9]{10,30}$/i, kwai: /^[A-Za-z0-9_-]{3,40}$/, taboola: /^[A-Za-z0-9_-]{1,40}$/ };

type IdPixel = { id: string; token?: string; apelido?: string; teste?: string };
export type PixelCfg = {
  id: string; nome: string; tipo: (typeof TIPOS)[number]; ativo: boolean; ids: IdPixel[];
  lead: boolean; atc: boolean | string; ic: boolean; icRegra: 'texto' | 'css' | 'url' | 's2s'; icMatch: string[]; icAuto: boolean;
  compra: 'aprovadas' | 'pendentes'; valor: 'venda' | 'comissao'; ip: 'v6v4' | 'v6' | 'nenhum';
  tiktokCompra: boolean; kwaiCompra: boolean; web: boolean; dominio: 'qualquer' | 'especifico';
};

async function lerTudo(): Promise<Record<string, PixelCfg[]>> {
  const rows = await d1Query('SELECT value FROM kv_config WHERE key = ?', [CHAVE_KV]);
  try {
    const v = JSON.parse(String(rows[0]?.value || '{}'));
    return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
  } catch { return {}; }
}

async function gravarTudo(tudo: Record<string, PixelCfg[]>) {
  await d1Query(
    `INSERT INTO kv_config (key, value, updated_at) VALUES (?, ?, CURRENT_TIMESTAMP)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = CURRENT_TIMESTAMP`,
    [CHAVE_KV, JSON.stringify(tudo)]
  );
}

/** Para a tela: o token vira só "tem token" (e os 4 últimos dígitos para reconhecer). */
const semSegredo = (p: PixelCfg) => ({
  ...p,
  ids: p.ids.map(({ token, ...resto }) => ({ ...resto, temToken: !!token, finalToken: token ? token.slice(-4) : '' })),
});

const txt = (v: unknown, max: number) => String(v ?? '').trim().slice(0, max);
const um = <T extends string>(v: unknown, ok: readonly T[], padrao: T): T => (ok.includes(v as T) ? (v as T) : padrao);

/** Valida o que veio da tela. Token vazio no editar = mantém o que já estava gravado. */
function validar(b: any, antigo?: PixelCfg): PixelCfg | string {
  const tipo = um(b?.tipo, TIPOS, 'meta');
  const nome = txt(b?.nome, 80);
  if (!nome) return 'Dê um nome ao pixel.';
  const ids: IdPixel[] = [];
  for (const e of Array.isArray(b?.ids) ? b.ids.slice(0, 10) : []) {
    const id = txt(e?.id, 40);
    if (!id) continue;
    if (!ID_RE[tipo].test(id)) return `ID de pixel inválido: ${id}`;
    const velho = antigo?.ids.find((x) => x.id === id);
    ids.push({ id, token: txt(e?.token, 600) || velho?.token || '', apelido: txt(e?.apelido, 60), teste: txt(e?.teste, 60) });
  }
  if ((tipo === 'meta' || tipo === 'tiktok' || tipo === 'kwai') && !ids.length) return 'Adicione pelo menos um ID de pixel.';
  const icMatch = (Array.isArray(b?.icMatch) ? b.icMatch : []).map((m: unknown) => txt(m, 300)).filter(Boolean).slice(0, 20);
  return {
    id: antigo?.id || randomBytes(6).toString('hex'), nome, tipo, ativo: antigo ? antigo.ativo : true, ids,
    lead: !!b?.lead,
    atc: tipo === 'kwai' ? um(b?.atc, ['desabilitado', 'pix', 'botao', 'whatsapp'] as const, 'desabilitado') : !!b?.atc,
    ic: !!b?.ic, icRegra: um(b?.icRegra, ['texto', 'css', 'url', 's2s'] as const, 'texto'), icMatch, icAuto: b?.icAuto !== false,
    compra: um(b?.compra, ['aprovadas', 'pendentes'] as const, 'aprovadas'), valor: um(b?.valor, ['venda', 'comissao'] as const, 'venda'),
    ip: um(b?.ip, ['v6v4', 'v6', 'nenhum'] as const, 'v6v4'),
    tiktokCompra: !!b?.tiktokCompra, kwaiCompra: !!b?.kwaiCompra, web: b?.web !== false, dominio: um(b?.dominio, ['qualquer', 'especifico'] as const, 'qualquer'),
  };
}

export async function GET(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const produto = await acharProduto(lerProduto(new URL(request.url).searchParams));
  if (!produto) return NextResponse.json({ error: 'Produto não encontrado.' }, { status: 404 });
  try {
    const tudo = await lerTudo();
    return NextResponse.json({ pixels: (tudo[produto.name] || []).map(semSegredo) });
  } catch (e) {
    console.error('pixels GET:', e);
    return NextResponse.json({ error: 'Não consegui ler os pixels. Tente de novo.' }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const body = await request.json().catch(() => ({}));
  const produto = await acharProduto(String(body.product || ''));
  if (!produto) return NextResponse.json({ error: 'Produto não encontrado.' }, { status: 404 });
  try {
    const tudo = await lerTudo();
    const lista = tudo[produto.name] || [];
    if (body.acao === 'salvar') {
      const antigo = body.pixel?.id ? lista.find((p) => p.id === body.pixel.id) : undefined;
      const novo = validar(body.pixel, antigo);
      if (typeof novo === 'string') return NextResponse.json({ error: novo }, { status: 400 });
      tudo[produto.name] = antigo ? lista.map((p) => (p.id === antigo.id ? novo : p)) : [...lista, novo].slice(0, 30);
    } else if (body.acao === 'ativo' || body.acao === 'apagar') {
      if (!lista.some((p) => p.id === body.id)) return NextResponse.json({ error: 'Pixel não encontrado.' }, { status: 404 });
      tudo[produto.name] = body.acao === 'apagar' ? lista.filter((p) => p.id !== body.id) : lista.map((p) => (p.id === body.id ? { ...p, ativo: !!body.ativo } : p));
    } else {
      return NextResponse.json({ error: 'Ação inválida.' }, { status: 400 });
    }
    await gravarTudo(tudo);
    return NextResponse.json({ ok: true, pixels: tudo[produto.name].map(semSegredo) });
  } catch (e) {
    console.error('pixels POST:', e);
    return NextResponse.json({ error: 'Não consegui gravar. Tente de novo.' }, { status: 500 });
  }
}
