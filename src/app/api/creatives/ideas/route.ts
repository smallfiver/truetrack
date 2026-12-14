import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/supabase';
import { d1Query } from '@/lib/d1';
import { askJson } from '@/lib/ai';

const SYSTEM = `Você é um copywriter sênior de Direct Response especializado em anúncios em vídeo no YouTube (Google Ads Demand Gen) para infoprodutos.

Tarefa: o criativo enviado é um CAMPEÃO de vendas. Crie variações SÓ do HOOK (os primeiros 3 a 8 segundos falados) e do CTA (a chamada final), mantendo o CORPO do vídeo intacto — as variações precisam encaixar no mesmo corpo sem regravar o resto.

Regras:
- Escreva no MESMO idioma do roteiro enviado (português, espanhol...).
- Cada hook com um ângulo diferente (curiosidade, segredo/revelação, dor, prova, história, contra-intuitivo, urgência).
- Hooks curtos, falados, naturais — no máximo 2 frases.
- Obedeça as políticas do Google Ads: nada de promessa de cura, resultado garantido, ganho financeiro garantido, "milagre" como garantia, afirmações médicas, ataque a características pessoais ("você que é gordo..."), falsa urgência enganosa ou clickbait sensacionalista. Religiosidade e fé podem ser usadas como tema, sem prometer resultado.
- CTA direto, dizendo o que fazer ("toque no botão abaixo e assista..."), sem prometer resultado.

Responda SOMENTE com JSON: {"hooks":[{"text":"...","angle":"..."}],"ctas":[{"text":"..."}]} com 5 hooks e 3 CTAs.`;

// POST: gera variações com a IA e salva como ideias do criativo.
export async function POST(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const b = await request.json().catch(() => ({}));
  if (!b.creative_key) return NextResponse.json({ error: 'creative_key obrigatório' }, { status: 400 });
  const script = String(b.script ?? '').trim();
  if (script.length < 20) return NextResponse.json({ error: 'Cole o roteiro (ou pelo menos o hook e o CTA atuais) do vídeo' }, { status: 400 });

  const prompt = [
    `Criativo: ${b.creative_label ?? b.creative_key}`,
    b.product ? `Produto: ${b.product}` : '',
    b.metrics ? `Desempenho: ${b.metrics}` : '',
    b.headlines?.length ? `Títulos usados no anúncio: ${b.headlines.join(' | ')}` : '',
    `Roteiro atual:\n${script.slice(0, 12000)}`,
  ].filter(Boolean).join('\n');

  try {
    const out = await askJson<{ hooks: { text: string; angle?: string }[]; ctas: { text: string }[] }>(SYSTEM, prompt);
    const rows = [
      ...(out.hooks ?? []).map((h) => ({ kind: 'hook', text: h.angle ? `[${h.angle}] ${h.text}` : h.text })),
      ...(out.ctas ?? []).map((c) => ({ kind: 'cta', text: c.text })),
    ];
    for (const r of rows) {
      await d1Query(
        'INSERT INTO upfiy_creative_ideas (creative_key, creative_label, kind, text) VALUES (?, ?, ?, ?)',
        [b.creative_key, b.creative_label ?? null, r.kind, r.text]
      );
    }
    return NextResponse.json({ ok: true, count: rows.length });
  } catch (err: any) {
    if (err.message === 'NO_AI_KEY') return NextResponse.json({ error: 'NO_AI_KEY' }, { status: 400 });
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}

// PATCH { id, status?, test_ad_id? } — acompanha o teste da variação.
export async function PATCH(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const b = await request.json().catch(() => ({}));
  const status = ['ideia', 'gravando', 'no_ar', 'venceu', 'perdeu'].includes(b.status) ? b.status : null;
  const adId = b.test_ad_id != null ? String(b.test_ad_id).replace(/\D/g, '') || null : undefined;
  await d1Query(
    `UPDATE upfiy_creative_ideas SET status = COALESCE(?, status)${adId !== undefined ? ', test_ad_id = ?' : ''} WHERE id = ?`,
    adId !== undefined ? [status, adId, b.id] : [status, b.id]
  );
  return NextResponse.json({ ok: true });
}

export async function DELETE(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const id = new URL(request.url).searchParams.get('id');
  await d1Query('DELETE FROM upfiy_creative_ideas WHERE id = ?', [id]);
  return NextResponse.json({ ok: true });
}
