import { fetchAuth } from './auth';

/**
 * Peças repetidas da interface, num lugar só.
 *
 * Estas quatro coisas estavam copiadas e coladas em ~20 telas: cada uma com a
 * sua versão do formatador de dinheiro, do POST autenticado e das classes de
 * cartão/campo. Quando a cor do cartão mudava, mudava em algumas telas e nas
 * outras não. Agora mora aqui.
 */

/** R$ 1.234,56 — use quando o centavo importa (uma venda, uma despesa). */
export const brl = (v: number) => (Number(v) || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

/** "R$ 141,32", "€ 19,90"... — mesma formatação do brl(), mas em qualquer moeda (client-safe,
 *  sem puxar d1Query pro navegador). Use nas telas de UM produto, com a moeda que a API devolver. */
export const moeda = (v: number, codigo = 'BRL') => {
  try { return (Number(v) || 0).toLocaleString('pt-BR', { style: 'currency', currency: codigo }); }
  catch { return `${codigo} ${(Number(v) || 0).toFixed(2)}`; }
};

/** Igual moeda(), sem centavo — para total grande. */
export const moeda0 = (v: number, codigo = 'BRL') => {
  try { return (Number(v) || 0).toLocaleString('pt-BR', { style: 'currency', currency: codigo, maximumFractionDigits: 0 }); }
  catch { return `${codigo} ${Math.round(Number(v) || 0)}`; }
};

/** R$ 1.235 — use em total grande, onde o centavo só polui. */
export const brl0 = (v: number) =>
  (Number(v) || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 });

/** POST autenticado com corpo JSON. */
export const post = (url: string, body: object) =>
  fetchAuth(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

/** Cartão padrão das telas (UTMify .card: #283046, raio .428rem = 6px, sombra 0 4px 24px, corpo 1.5rem). */
export const card = 'bg-[#283046] rounded-[6px] p-5 shadow-[0_4px_24px_0_rgba(34,41,47,0.24)]';

/** Campo de texto padrão (UTMify .form-control: 38px, .571rem 1rem, borda #404656, texto #b4b7bd, foco azul). */
export const inp = 'bg-[#283046] border border-[#404656] rounded-[5px] px-3.5 py-2 text-sm text-zinc-300 placeholder:text-[#676d7d] outline-none transition-[border-color,box-shadow] duration-150 focus:border-[#005AE3] focus:shadow-[0_3px_10px_0_rgba(34,41,47,0.1)] disabled:opacity-50';

/** Campo para conteúdo técnico (UTM, chave, URL). */
export const inpMono = 'bg-[#283046] border border-[#404656] rounded-[5px] px-3 py-2 text-xs text-zinc-300 outline-none font-mono focus:border-[#005AE3]';

/** Botões UTMify (.btn: 38px de altura, .786rem 1.5rem, 14px peso 500, raio 5px). */
const btnBase = 'inline-flex items-center justify-center gap-2 h-[38px] px-[21px] rounded-[5px] border text-sm font-medium leading-none whitespace-nowrap cursor-pointer transition-[color,background-color,border-color,box-shadow] duration-150 focus-visible:outline-none focus-visible:shadow-[0_0_0_0.25rem_rgba(0,90,227,0.25)] disabled:opacity-65 disabled:cursor-not-allowed disabled:shadow-none';
/** Azul cheio (.btn-primary): hover só ganha a sombra azul embaixo. */
export const btnPrimario = `${btnBase} bg-[#005AE3] border-[#005AE3] text-white hover:shadow-[0_8px_25px_-8px_#005AE3]`;
/** Contorno (.btn-outline-primary no tema escuro): borda e texto #ccc, hover #ddd. */
export const btnContorno = `${btnBase} bg-transparent border-[#cccccc] text-[#cccccc] hover:border-[#dddddd] hover:text-[#dddddd] hover:bg-[#005AE3]/[0.04]`;
