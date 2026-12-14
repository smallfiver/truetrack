// AUTOTESTE da sugestão da Fila do dia na tela Escala (src/lib/escala-sugestao.ts). Não toca em banco nem em plataforma.
//   node scripts/teste-escala-sugestao.ts
import assert from 'node:assert/strict';

type Mod = typeof import('../src/lib/escala-sugestao');
const M: Mod = await import(new URL('../src/lib/escala-sugestao.ts', import.meta.url).href);

const it = (tipo: string, gasto: number, extra: Record<string, unknown> = {}) => ({ tipo, gasto, detalhe: 'detalhe da fila', ...extra });

// Escalar: real confirma → escalar; real abaixo do empate → segurar; sem venda real conhecida → usa o Google
let r = M.sugerir(it('escalar', 300, { vendasReais: 6, fatReal: 540, roasGoogle: 1.5 }));
assert.equal(r.acao, 'escalar');
assert.match(r.porque, /ROAS real 1,80x/);
r = M.sugerir(it('escalar', 300, { vendasReais: 2, fatReal: 210, roasGoogle: 1.5 }));
assert.equal(r.acao, 'segurar');
assert.match(r.porque, /Google mostra ROAS 1,50x, mas a venda real dá 0,70x/);
r = M.sugerir(it('escalar', 300, { roasGoogle: 1.3 }));
assert.equal(r.acao, 'escalar');
assert.match(r.porque, /ROAS Google 1,30x/);

// Gastando sem vender: sem venda real → cortar; com venda real → segurar (tag)
r = M.sugerir(it('sem_vender', 180, { vendasReais: 0, fatReal: 0, roasGoogle: 0 }));
assert.equal(r.acao, 'cortar');
assert.match(r.porque, /Gastou R\$ 180 em 3 dias sem nenhuma venda/);
r = M.sugerir(it('sem_vender', 180, { vendasReais: 2, fatReal: 200, roasGoogle: 0 }));
assert.equal(r.acao, 'segurar');
assert.match(r.porque, /2 venda\(s\) real\(is\) \(ROAS 1,11x\)/);

// ROAS baixo: sempre segurar; avisa quando o real diverge
r = M.sugerir(it('campanha_ruim', 400, { vendasReais: 1, fatReal: 200, roasGoogle: 0.6 }));
assert.equal(r.acao, 'segurar');
assert.match(r.porque, /real 0,50x/);
r = M.sugerir(it('campanha_ruim', 400, { vendasReais: 5, fatReal: 500, roasGoogle: 0.6 }));
assert.equal(r.acao, 'segurar');
assert.match(r.porque, /não corte antes de conferir/);

// Outros tipos: corrigir, com o detalhe da fila
r = M.sugerir(it('conta_caiu', 900));
assert.deepEqual(r, { acao: 'corrigir', porque: 'detalhe da fila' });

// ROAS real: null sem gasto ou sem faturamento conhecido
assert.equal(M.roasReal(it('escalar', 0, { fatReal: 10 })), null);
assert.equal(M.roasReal(it('escalar', 100)), null);
assert.equal(M.roasReal(it('escalar', 100, { fatReal: 150 })), 1.5);

console.log('ok — sugestão da escala');
