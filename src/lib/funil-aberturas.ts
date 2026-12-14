import { d1Query } from '@/lib/d1';

// Abertura dos e-mails do funil. Cada e-mail leva um pixel 1x1 assinado (HMAC com FUNNEL_OPTOUT_SECRET) que aponta
// para /api/funnels/abrir; ao carregar, grava em upfiy_funnel_sends (opened_at = 1ª abertura, opens = quantas vezes).
// Limites honestos: quem bloqueia imagens não conta; o Apple Mail (proteção de privacidade) abre o pixel sozinho e
// pode inflar; o Gmail guarda a imagem e conta no máximo 1ª abertura de cada leitor. É sinal de interesse, não prova.

let garantido = false;

/** Cria as colunas na 1ª vez (idempotente). Falha em silêncio se já existem. */
export async function garantirColunasAbertura(): Promise<void> {
  if (garantido) return;
  for (const col of ['opened_at TEXT', 'opens INTEGER DEFAULT 0']) {
    try { await d1Query(`ALTER TABLE upfiy_funnel_sends ADD COLUMN ${col}`); } catch { /* já existe */ }
  }
  garantido = true;
}
