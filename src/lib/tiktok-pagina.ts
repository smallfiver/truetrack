import { NextResponse } from 'next/server';

// Página de resultado da conexão com o TikTok (depois do "Autorizar"), no mesmo visual da do Google (paginaOauth do Worker).

const esc = (s: unknown) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string));

const SVG_MARCA = '<svg width="34" height="34" viewBox="0 0 512 512" aria-hidden="true"><rect width="512" height="512" rx="112" fill="#161D31"/><path d="M194 95H320V199H232L176 250V379L80 301V199Z" fill="#005AE3"/><path d="M318 417H192V313H280L336 262V133L432 211V313Z" fill="#005AE3"/></svg>';
const SVG_TIKTOK = '<svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true"><path fill="#fff" d="M19.6 6.7a4.8 4.8 0 0 1-3.8-4.2V2h-3.4v13.7a2.9 2.9 0 1 1-2-2.8V9.4a6.3 6.3 0 1 0 5.4 6.2V9a8.2 8.2 0 0 0 4.8 1.5V7.1a4.8 4.8 0 0 1-1-.4z"/></svg>';

const linha = (nome: string, id: string) =>
  `<li style="display:flex;justify-content:space-between;gap:12px;padding:9px 12px;border-top:1px solid rgba(255,255,255,.06)">` +
  `<span style="color:#f4f4f5;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(nome)}</span>` +
  `<span style="color:#a1a1aa;font-family:ui-monospace,Consolas,monospace;font-size:12px">${esc(id)}</span></li>`;

type Extra = { contas: { id: string; name: string }[]; produto?: string | null };

export function paginaTikTok(opts: { ok: boolean; titulo: string; mensagem?: string; voltar: string; extra?: Extra }) {
  const { ok, titulo, mensagem, voltar, extra } = opts;
  const verde = '#22c55e';
  const cor = ok ? verde : '#ef4444';
  const contas = extra?.contas ?? [];
  const mostradas = contas.slice(0, 8);
  const caixa = 'text-align:left;border:1px solid rgba(255,255,255,.08);border-radius:12px;overflow:hidden;margin-bottom:18px';
  const rotulo = 'padding:10px 12px;font-size:12px;letter-spacing:.04em;text-transform:uppercase;color:#a1a1aa';

  const detalhe = extra
    ? `<div style="display:flex;align-items:center;gap:10px;justify-content:center;margin:0 0 18px;color:#d4d4d8;font-size:14px">${SVG_TIKTOK}<span>TikTok Ads</span></div>` +
      `<div style="${caixa}"><div style="${rotulo}">Contas conectadas · Accounts connected (${contas.length})</div>` +
      `<ul style="list-style:none;margin:0;padding:0;font-size:14px">${mostradas.map((c) => linha(c.name, c.id)).join('')}` +
      `${contas.length > mostradas.length ? `<li style="padding:9px 12px;border-top:1px solid rgba(255,255,255,.06);color:#a1a1aa">+ ${contas.length - mostradas.length} · more</li>` : ''}</ul></div>` +
      (extra.produto
        ? `<div style="${caixa};padding:12px 14px;font-size:14px;color:#d4d4d8"><span style="color:#a1a1aa;font-size:12px;letter-spacing:.04em;text-transform:uppercase">Ligadas ao produto · Linked to product</span><div style="margin-top:4px;color:#fafafa;font-weight:600">${esc(extra.produto)}</div></div>`
        : '') +
      `<div style="text-align:left;border:1px solid rgba(255,255,255,.08);border-radius:12px;padding:12px 14px;margin-bottom:22px;font-size:13px;line-height:1.55;color:#d4d4d8">` +
      `<div style="font-size:12px;letter-spacing:.04em;text-transform:uppercase;color:#a1a1aa;margin-bottom:6px">O que você autorizou · What you authorized</div>` +
      `<div>• Ler métricas, gasto e status de campanhas, grupos e anúncios <span style="color:#71717a">· Read metrics and status</span></div>` +
      `<div>• Pausar/ativar e ajustar orçamento, só a pedido da equipe <span style="color:#71717a">· Pause, enable, budgets on team request</span></div>` +
      `<div>• Criativos e públicos das suas contas <span style="color:#71717a">· Creatives and audiences</span></div>` +
      `<div>• Ver os pixels e enviar as vendas confirmadas como eventos <span style="color:#71717a">· Pixels and conversion events</span></div></div>`
    : `<p style="color:#a1a1aa;font-size:14px;line-height:1.6;margin:0 0 22px">${esc(mensagem)}</p>`;

  const botoes =
    `<a href="${esc(voltar)}" style="display:inline-block;background:#005AE3;color:#fff;text-decoration:none;font-weight:600;font-size:14px;padding:11px 22px;border-radius:10px">${ok ? 'Voltar ao painel · Back to dashboard' : 'Tentar de novo · Try again'}</a>` +
    (ok
      ? `<p style="color:#71717a;font-size:12px;margin:16px 0 0">Pode fechar esta aba. Para revogar o acesso: TikTok Business Center → Configurações → Apps autorizados.</p>`
      : '');

  const html =
    `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(titulo)} — TrueTrack</title></head>` +
    `<body style="margin:0;background:#0f0f11;color:#e4e4e7;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif">` +
    `<main style="min-height:100vh;display:flex;align-items:center;justify-content:center;padding:24px">` +
    `<div style="width:100%;max-width:560px;background:#161D31;border:1px solid rgba(255,255,255,.08);border-radius:18px;padding:32px 28px;text-align:center">` +
    `<div style="display:flex;align-items:center;justify-content:center;gap:10px;margin-bottom:24px">${SVG_MARCA}<span style="font-weight:800;font-size:18px;color:#fafafa">TrueTrack</span></div>` +
    `<div style="width:54px;height:54px;border-radius:50%;margin:0 auto 14px;display:flex;align-items:center;justify-content:center;background:${cor}22;color:${cor};font-size:28px;font-weight:700">${ok ? '&#10003;' : '&#10007;'}</div>` +
    `<h1 style="font-size:22px;font-weight:700;margin:0 0 ${extra ? 6 : 10}px;color:#fafafa">${esc(titulo)}</h1>` +
    (extra ? `<p style="color:${verde};font-size:13px;margin:0 0 16px">TikTok Ads conectado · connected</p>` : '') +
    detalhe + botoes +
    `</div></main></body></html>`;

  return new NextResponse(html, { status: ok ? 200 : 400, headers: { 'content-type': 'text/html; charset=utf-8' } });
}
