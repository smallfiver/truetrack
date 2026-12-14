import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/supabase';
import { d1Query } from '@/lib/d1';

// WhatsApp oficial (Meta Cloud API). Credenciais no kv_config — nunca voltam pra tela.
// Mensagem iniciada por nós só sai com MODELO aprovado pela Meta: cada passo de
// WhatsApp do funil vira um modelo (variáveis {{1}} nome, {{2}} produto, {{3}} link/código Pix).
const GRAPH = 'https://graph.facebook.com/v21.0';

async function creds() {
  const rows = await d1Query("SELECT key, value FROM kv_config WHERE key IN ('WA_TOKEN', 'WA_PHONE_ID', 'WA_WABA_ID')");
  const g = (k: string) => rows.find((r) => r.key === k)?.value as string | undefined;
  return { token: g('WA_TOKEN'), phoneId: g('WA_PHONE_ID'), wabaId: g('WA_WABA_ID') };
}

async function graph(path: string, token: string, body?: object) {
  const res = await fetch(`${GRAPH}/${path}`, {
    method: body ? 'POST' : 'GET',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
    cache: 'no-store',
    signal: AbortSignal.timeout(20000),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.error?.error_user_msg || data?.error?.message || `Meta HTTP ${res.status}`);
  return data;
}

async function refreshStatuses(token: string, wabaId: string) {
  const data = await graph(`${wabaId}/message_templates?fields=name,status,language&limit=200`, token);
  const map = new Map<string, string>((data.data || []).map((t: any) => [`${t.name}|${t.language}`, t.status]));
  const steps = await d1Query("SELECT id, wa_template_pt, wa_template_es FROM upfiy_funnel_steps WHERE channel = 'whatsapp'");
  for (const s of steps) {
    const pt = s.wa_template_pt ? map.get(`${s.wa_template_pt}|pt_BR`) ?? null : null;
    const es = s.wa_template_es ? map.get(`${s.wa_template_es}|es`) ?? null : null;
    await d1Query('UPDATE upfiy_funnel_steps SET wa_status_pt = COALESCE(?, wa_status_pt), wa_status_es = COALESCE(?, wa_status_es) WHERE id = ?', [pt, es, s.id]);
  }
}

export async function GET(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const c = await creds();
  if (!c.token || !c.phoneId) return NextResponse.json({ connected: false });
  try {
    const n = await graph(`${c.phoneId}?fields=display_phone_number,verified_name,quality_rating`, c.token);
    if (c.wabaId) await refreshStatuses(c.token, c.wabaId).catch(() => {});
    return NextResponse.json({ connected: true, number: n.display_phone_number, name: n.verified_name, quality: n.quality_rating, hasWaba: !!c.wabaId });
  } catch (err: any) {
    return NextResponse.json({ connected: false, error: err.message });
  }
}

export async function POST(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const b = await request.json().catch(() => ({}));

  if (b.action === 'connect') {
    const token = String(b.token || '').trim(), phoneId = String(b.phone_id || '').replace(/\D/g, ''), wabaId = String(b.waba_id || '').replace(/\D/g, '');
    if (token.length < 50 || !phoneId || !wabaId) return NextResponse.json({ error: 'Preencha o token, o ID do número e o ID da conta do WhatsApp Business' }, { status: 400 });
    try {
      const n = await graph(`${phoneId}?fields=display_phone_number,verified_name`, token);
      await graph(`${wabaId}/message_templates?limit=1`, token);
      for (const [k, v] of [['WA_TOKEN', token], ['WA_PHONE_ID', phoneId], ['WA_WABA_ID', wabaId]]) {
        await d1Query('INSERT OR REPLACE INTO kv_config (key, value, updated_at) VALUES (?, ?, CURRENT_TIMESTAMP)', [k, v]);
      }
      return NextResponse.json({ ok: true, number: n.display_phone_number, name: n.verified_name });
    } catch (err: any) {
      return NextResponse.json({ error: `A Meta recusou: ${err.message}` }, { status: 400 });
    }
  }

  if (b.action === 'submit_template') {
    const c = await creds();
    if (!c.token || !c.wabaId) return NextResponse.json({ error: 'Conecte o WhatsApp oficial primeiro' }, { status: 400 });
    const step = (await d1Query('SELECT * FROM upfiy_funnel_steps WHERE id = ?', [Number(b.step_id)]))[0];
    if (!step || step.channel !== 'whatsapp') return NextResponse.json({ error: 'Passo não encontrado' }, { status: 404 });
    const lang = b.lang === 'es' ? 'es' : 'pt';
    const raw = String(step[`body_${lang}`] || '').trim();
    if (!raw) return NextResponse.json({ error: 'Escreva o texto antes de enviar' }, { status: 400 });
    // Variáveis numeradas em sequência na ordem fixa nome, produto, link (a Meta exige {{1}},{{2}}… sem buraco).
    // O monitor da VPS (funnel_wa_params) monta os parâmetros pela MESMA ordem a partir do texto salvo.
    // Reembolso e chargeback não vendem nada: {link} é opcional neles; nos outros gatilhos continua obrigatório.
    const vars = [['{nome}', lang === 'es' ? 'María' : 'Maria'], ['{produto}', lang === 'es' ? 'Curso Ejemplo' : 'Curso Exemplo'], ['{link}', 'https://pay.exemplo.com/abc123']] as const;
    const usadas = vars.filter(([v]) => raw.includes(v));
    const linkOpcional = step.kind === 'refund' || step.kind === 'chargeback';
    const faltam = vars.filter(([v]) => !raw.includes(v) && !(v === '{link}' && linkOpcional)).map(([v]) => v);
    if (faltam.length) return NextResponse.json({ error: `O texto do WhatsApp precisa ter ${faltam.join(', ')}` }, { status: 400 });
    let text = raw.replace(/<[^>]+>/g, '');
    usadas.forEach(([v], i) => { text = text.split(v).join(`{{${i + 1}}}`); });
    if (/^\s*\{\{|\}\}\s*$/.test(text)) return NextResponse.json({ error: 'A Meta não aceita texto começando ou terminando com variável: coloque uma palavra antes/depois' }, { status: 400 });
    const name = `upfiy_${step.kind}_${step.id}_${Date.now().toString(36).slice(-4)}`.toLowerCase();
    try {
      await graph(`${c.wabaId}/message_templates`, c.token, {
        name, language: lang === 'es' ? 'es' : 'pt_BR', category: 'UTILITY',
        components: [{ type: 'BODY', text, example: { body_text: [usadas.map(([, ex]) => ex)] } }],
      });
      await d1Query(`UPDATE upfiy_funnel_steps SET wa_template_${lang} = ?, wa_status_${lang} = 'PENDING' WHERE id = ?`, [name, step.id]);
      return NextResponse.json({ ok: true, name });
    } catch (err: any) {
      return NextResponse.json({ error: `A Meta recusou o modelo: ${err.message}` }, { status: 400 });
    }
  }
  return NextResponse.json({ error: 'Ação desconhecida' }, { status: 400 });
}
