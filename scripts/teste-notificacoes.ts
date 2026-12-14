// Autoteste das Notificações (sem banco):  npx tsx scripts/teste-notificacoes.ts
import assert from 'node:assert/strict';
import { normalizarConfig, valorDoAviso, textoAviso } from '@/lib/produto-config';
import { agendaVigia } from '@/lib/agenda-vigia';

const tx = { imposto_pct: 10, taxa_extra_pct: 0 };
assert.equal(valorDoAviso(100, 96, 'comissao', false, tx), 96);
assert.equal(valorDoAviso(100, 96, 'total', false, tx), 100);
assert.equal(valorDoAviso(100, 96, 'liquido', false, tx, 6), 80);      // 96 − 10% de 100 − 6
assert.equal(valorDoAviso(100, 96, 'comissao', true, tx), 100);       // pendente: sem comissão ainda
assert.equal(valorDoAviso(100, 120, 'comissao', false, tx), 100);     // comissão inválida cai no bruto
assert.equal(valorDoAviso(100, 96, 'esconder', false, tx), null);
assert.equal(valorDoAviso(10, 9, 'liquido', false, tx, 50), 0);       // nunca negativo

// Config antiga (sem valor_tipo / nome_produto) continua igual; `valor` desligado vira "Esconder".
let c = normalizarConfig({ notificacoes: { valor: true, produto: true } });
assert.equal(c.notificacoes.valor_tipo, 'comissao'); assert.equal(c.notificacoes.nome_produto, false);
c = normalizarConfig({ notificacoes: { valor: false, valor_tipo: 'total' } });
assert.equal(c.notificacoes.valor_tipo, 'esconder');
c = normalizarConfig({ notificacoes: { valor: true, valor_tipo: 'esconder' } });
assert.equal(c.notificacoes.valor_tipo, 'comissao');
c = normalizarConfig({ notificacoes: { valor: true, valor_tipo: 'lixo' } });
assert.equal(c.notificacoes.valor_tipo, 'comissao');

const n = { ...normalizarConfig(null).notificacoes, produto: true, campanha: true, nome_produto: true };
assert.equal(textoAviso(n, { evento: 'Venda aprovada', dashboard: 'PD15', produto: 'MM-IT', valor: 'R$ 84,90', campanha: 'c1' }),
  'Venda aprovada | PD15 | MM-IT | Comissão: R$ 84,90 | Campanha c1');
assert.equal(textoAviso({ ...n, valor_tipo: 'esconder', nome_produto: false }, { evento: 'Pix gerado', dashboard: 'PD15', produto: 'x', valor: null, campanha: null }),
  'Pix gerado | PD15');

// Agenda do vigia: padrões e kv.
let ag = agendaVigia({});
assert.deepEqual([...new Set(ag.map((i) => i.hora))], [8, 9, 12, 23]); // sem GRUPO_CRIATIVOS: criativos não sai
ag = agendaVigia({ GRUPO_CRIATIVOS: '1203@g.us', CRIATIVOS_PARCIAL_HORAS: '12,18', RELATORIO_HORA: '7' });
assert.deepEqual(ag.filter((i) => i.padrao === 'criativos').map((i) => i.hora), [12, 18, 23]);
assert.ok(ag.some((i) => i.hora === 7 && i.kv === 'RELATORIO_HORA'));
ag = agendaVigia({ GRUPO_CRIATIVOS: 'g', AVISO_CRIATIVOS: 'off' });
assert.equal(ag.filter((i) => i.padrao === 'criativos').length, 0);
ag = agendaVigia({ GRUPO_CRIATIVOS: 'g', CRIATIVOS_PARCIAL_HORAS: 'x,1' });
assert.deepEqual(ag.filter((i) => i.kv === 'CRIATIVOS_PARCIAL_HORAS').map((i) => i.hora), [15, 18]);
console.log('ok: notificações');
