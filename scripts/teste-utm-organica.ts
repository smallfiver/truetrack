// Teste dos links das Integrações (UTMs orgânicas e Testes). Sem rede, sem banco.
// Uso: npx tsx scripts/teste-utm-organica.ts
import assert from 'node:assert/strict';
import { juntarParametros, montarLinkDeTeste, montarUrlOrganica } from '@/lib/utm-organica';

// Vazios ficam de fora; ordem fixa das UTMs; extras no fim.
assert.equal(
  montarUrlOrganica('https://site.com/pv', { utm_source: 'bio', utm_medium: 'instagram', utm_term: '' }, [{ nome: 'xcod', valor: 'abc' }, { nome: '', valor: 'x' }]),
  'https://site.com/pv?utm_source=bio&utm_medium=instagram&xcod=abc',
);
// utm_source é obrigatório; sem URL não gera.
assert.equal(montarUrlOrganica('https://site.com', { utm_medium: 'x' }), '');
assert.equal(montarUrlOrganica('  ', { utm_source: 'bio' }), '');
// Mantém query e hash existentes; troca o parâmetro repetido em vez de duplicar.
assert.equal(juntarParametros('https://s.com/?a=1&utm_source=velho#topo', [['utm_source', 'novo']]), 'https://s.com/?a=1&utm_source=novo#topo');
// Codifica espaço e caracteres especiais.
assert.equal(montarUrlOrganica('https://s.com', { utm_source: 'meu post', utm_campaign: 'a&b' }), 'https://s.com?utm_source=meu%20post&utm_campaign=a%26b');
// Link de teste: só http(s); fonte vazia vira "teste".
assert.equal(montarLinkDeTeste('site.com', 'google'), '');
assert.equal(montarLinkDeTeste('https://site.com/pv', ''), 'https://site.com/pv?utm_source=teste&utm_medium=teste&utm_campaign=teste-truetrack');
assert.equal(montarLinkDeTeste('https://site.com/pv?x=1', 'tiktok'), 'https://site.com/pv?x=1&utm_source=tiktok&utm_medium=teste&utm_campaign=teste-truetrack');

console.log('ok: utm-organica');
