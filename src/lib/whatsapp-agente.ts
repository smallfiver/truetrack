/**
 * Peças do agente no WhatsApp (API oficial da Meta). Só o número do dono é atendido.
 * Rota: src/app/api/whatsapp/agente/route.ts. Teste: scripts/teste-whatsapp-agente.ts.
 */
import { createHmac, timingSafeEqual } from 'crypto';

export const GRAPH = 'https://graph.facebook.com/v21.0';
const LIMITE_WA = 4000; // o WhatsApp recusa texto acima de 4096 caracteres

/** As duas formas de um celular BR: com e sem o 9 (a Meta às vezes entrega o `from` sem o 9). */
export function variantesBR(numero: string): string[] {
  const d = String(numero || '').replace(/\D/g, '');
  const m = d.match(/^55(\d{2})9?(\d{8})$/);
  if (!m) return d ? [d] : [];
  return [`55${m[1]}9${m[2]}`, `55${m[1]}${m[2]}`];
}

export function ehDono(from: string, dono: string): boolean {
  const aceitos = new Set(variantesBR(dono));
  return aceitos.size > 0 && variantesBR(from).some((v) => aceitos.has(v));
}

/** Confere o X-Hub-Signature-256 da Meta (HMAC do corpo cru com o segredo do app). */
export function assinaturaValida(corpo: string, cabecalho: string | null, segredo: string): boolean {
  if (!cabecalho || !segredo) return false;
  const esperado = Buffer.from(`sha256=${createHmac('sha256', segredo).update(corpo, 'utf8').digest('hex')}`);
  const recebido = Buffer.from(cabecalho);
  return esperado.length === recebido.length && timingSafeEqual(esperado, recebido);
}

export type MsgWA = { id: string; from: string; tipo: string; texto: string; phoneId: string };

/** Mensagens que chegaram no webhook (ignora status de entrega/leitura). */
export function extrairMensagens(payload: any): MsgWA[] {
  const out: MsgWA[] = [];
  for (const entry of payload?.entry ?? []) {
    for (const ch of entry?.changes ?? []) {
      if (ch?.field !== 'messages') continue;
      const phoneId = String(ch?.value?.metadata?.phone_number_id || '');
      for (const m of ch?.value?.messages ?? []) {
        const tipo = String(m?.type || '');
        const texto = tipo === 'text' ? String(m?.text?.body || '') : tipo === 'interactive' ? String(m?.interactive?.button_reply?.title || '') : '';
        out.push({ id: String(m?.id || ''), from: String(m?.from || ''), tipo, texto: texto.trim(), phoneId });
      }
    }
  }
  return out;
}

export const ehConfirmo = (texto: string) => /^\s*confirmo\s*[.!]*\s*$/i.test(texto);

/** Markdown da IA para o formato do WhatsApp: **x** vira *x*, título com # vira linha em negrito. */
export function paraWhatsApp(texto: string): string {
  return texto.replace(/\*\*(.+?)\*\*/g, '*$1*').replace(/^#{1,6}\s+(.+)$/gm, '*$1*');
}

/** Corta em pedaços que cabem numa mensagem, preferindo quebrar em linha. */
export function partes(texto: string, max = LIMITE_WA): string[] {
  const out: string[] = [];
  let resto = texto;
  while (resto.length > max) {
    let corte = resto.lastIndexOf('\n', max);
    if (corte < max / 2) corte = max;
    out.push(resto.slice(0, corte).trimEnd());
    resto = resto.slice(corte).trimStart();
  }
  if (resto.trim()) out.push(resto);
  return out;
}

export async function enviarTexto(phoneId: string, token: string, para: string, texto: string): Promise<void> {
  for (const p of partes(paraWhatsApp(texto))) {
    const r = await fetch(`${GRAPH}/${phoneId}/messages`, {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ messaging_product: 'whatsapp', to: para, type: 'text', text: { preview_url: false, body: p } }),
      signal: AbortSignal.timeout(20_000),
    });
    if (!r.ok) throw new Error(`WhatsApp HTTP ${r.status}: ${(await r.text()).slice(0, 200)}`);
  }
}
