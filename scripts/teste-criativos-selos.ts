// AUTOTESTE dos selos da tela Criativos (src/lib/criativos-selos.ts). Não toca em banco nem em plataforma.
//   node scripts/teste-criativos-selos.ts        (Node 23.6+ tira os tipos sozinho; no 22 use --experimental-strip-types)
import assert from 'node:assert/strict';

type Mod = typeof import('../src/lib/criativos-selos');
const M: Mod = await import(new URL('../src/lib/criativos-selos.ts', import.meta.url).href);

const c = (key: string, sales: number, revenue: number, cost: number, products = ['PD1'], extra: Partial<{ videoId: string | null; dias: Record<string, number[]> }> = {}) =>
  ({ key, videoId: 'v' + key, sales, revenue, cost, products, ...extra });

// Ordem do vigia: vendas, depois faturamento, depois gasto
const ord = [c('a', 2, 100, 10), c('b', 3, 50, 10), c('c', 2, 200, 10), c('d', 2, 200, 50)].sort(M.ordemVigia).map((x) => x.key);
assert.deepEqual(ord, ['b', 'd', 'c', 'a']);

// Pódio por oferta: só quem deu lucro; até 3 por oferta; criativo em 2 ofertas fica com a melhor posição
const lista = [
  c('x1', 5, 500, 200), c('x2', 4, 400, 100), c('x3', 3, 100, 300) /* prejuízo */, c('x4', 2, 200, 100), c('x5', 1, 100, 50),
  c('y1', 1, 80, 40, ['PD2']), c('x5b', 1, 90, 40, ['PD1', 'PD2']),
];
const p = M.medalhas(lista);
assert.equal(p.get('x1'), 1);
assert.equal(p.get('x2'), 2);
assert.equal(p.has('x3'), false);
assert.equal(p.get('x4'), 3);
assert.equal(p.has('x5'), false);
assert.equal(p.get('x5b'), 1); // na PD2 empata em venda com y1 e fatura mais
assert.equal(p.get('y1'), 2);
// sem vídeo nunca entra no pódio (vigia ignora venda sem vídeo)
assert.equal(M.medalhas([c('z', 9, 900, 1, ['PD1'], { videoId: null })]).size, 0);

// Mínimo do "sem venda": 30 (1 dia), 100 (até 7), 300 (mais)
assert.equal(M.gastoMinimoSemVenda(1), 30);
assert.equal(M.gastoMinimoSemVenda(7), 100);
assert.equal(M.gastoMinimoSemVenda(8), 300);

// Janelas hoje / ontem / 7 dias
const hoje = '2026-11-09';
const dias: Record<string, number[]> = {
  '2026-11-09': [10, 100, 2, 1, 50, 0],
  '2026-11-08': [20, 200, 4, 0, 0, 0],
  '2026-11-03': [30, 300, 6, 2, 90, 0],
  '2026-11-02': [99, 0, 0, 9, 999, 0], // fora dos 7 dias
};
const j = M.janelas(dias, hoje);
assert.equal(j.hoje.vendas, 1);
assert.equal(j.ontem.gasto, 20);
assert.equal(j.ontem.roas, 0);
assert.equal(j.d7.gasto, 60);
assert.equal(j.d7.vendas, 3);
assert.equal(M.janelas({}, hoje).hoje.roas, null);

// Fadiga: CTR recente < 65% do anterior, com volume mínimo
const serie = (ctrRecente: number, imprRecente = 2000, gastoRecente = 25): Record<string, number[]> => {
  const s: Record<string, number[]> = {};
  for (let i = 1; i <= 3; i++) s[M.somaDias(hoje, -i)] = [gastoRecente, imprRecente, imprRecente * ctrRecente, 0, 0, 0];
  for (let i = 4; i <= 10; i++) s[M.somaDias(hoje, -i)] = [25, 2000, 2000 * 0.02, 0, 0, 0];
  return s;
};
assert.equal(M.fadiga(serie(0.01), hoje), 'CTR 2,0% → 1,0%');
assert.equal(M.fadiga(serie(0.015), hoje), null); // 75% do anterior: não cansou
assert.equal(M.fadiga(serie(0.01, 1000), hoje), null); // só 3.000 impressões recentes
assert.equal(M.fadiga(serie(0.01, 2000, 10), hoje), null); // gastou só R$ 30 em 3 dias
assert.equal(M.fadiga(undefined, hoje), null);

// Selos e porquê
const s = M.selar([
  c('camp', 3, 300, 100),
  c('prom', 1, 60, 50, ['PD1']),
  c('ruim', 1, 40, 90),
  c('zero', 0, 0, 120),
  c('pouco', 0, 0, 80),
  c('semvideo', 4, 400, 0, ['PD1'], { videoId: null }),
  c('cansado', 0, 0, 20, ['PD1'], { dias: serie(0.01) }),
], { diasPeriodo: 7, hoje });
assert.deepEqual(s.get('camp')!.selos, ['campeao']);
assert.equal(s.get('camp')!.medalha, 1);
assert.match(s.get('camp')!.porque, /1º com lucro da oferta · 3 venda\(s\), ROAS 3,00x/);
assert.equal(s.get('prom')!.medalha, 2); // 2º com lucro também é pódio
assert.deepEqual(s.get('ruim')!.selos, ['prejuizo']);
assert.deepEqual(s.get('zero')!.selos, ['sem_venda']);
assert.match(s.get('zero')!.porque, /limite R\$ 100 para 7 dia/);
assert.deepEqual(s.get('pouco')!.selos, []); // R$ 80 < R$ 100: ainda não julga
assert.deepEqual(s.get('semvideo')!.selos, []);
assert.deepEqual(s.get('cansado')!.selos, ['cansando']);
// promissor = lucro fora do pódio
const s2 = M.selar([c('a', 5, 500, 100), c('b', 4, 400, 100), c('c', 3, 300, 100), c('d', 1, 100, 90)], { diasPeriodo: 1, hoje });
assert.deepEqual(s2.get('d')!.selos, ['promissor']);

console.log('ok — selos dos criativos');
