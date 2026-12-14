// Teste das peças do agente no WhatsApp (sem rede, sem banco).
// Uso: npx tsx scripts/teste-whatsapp-agente.ts
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { assinaturaValida, ehConfirmo, ehDono, extrairMensagens, paraWhatsApp, partes, variantesBR } from '@/lib/whatsapp-agente';

const DONO = '5521900000000'; // número falso

// Número: com e sem o 9, e outros números barrados.
assert.deepEqual(variantesBR('+55 21 90000-0000'), ['5521900000000', '552100000000']);
assert.ok(ehDono('5521900000000', DONO));
assert.ok(ehDono('552100000000', DONO), 'from sem o 9 também é o dono');
assert.ok(!ehDono('5521911111111', DONO));
assert.ok(!ehDono('', DONO));
assert.ok(!ehDono('5521900000000', ''), 'sem dono configurado ninguém passa');

// Assinatura da Meta.
const segredo = 'segredo-de-teste';
const corpo = '{"a":1}';
const sig = `sha256=${createHmac('sha256', segredo).update(corpo).digest('hex')}`;
assert.ok(assinaturaValida(corpo, sig, segredo));
assert.ok(!assinaturaValida(corpo + ' ', sig, segredo), 'corpo alterado');
assert.ok(!assinaturaValida(corpo, sig, 'outro'), 'segredo errado');
assert.ok(!assinaturaValida(corpo, null, segredo), 'sem cabeçalho');
assert.ok(!assinaturaValida(corpo, sig, ''), 'sem segredo configurado');

// Leitura do webhook: texto, áudio e status (status não vira mensagem).
const payload = { entry: [{ changes: [
  { field: 'messages', value: { metadata: { phone_number_id: 'P1' }, messages: [
    { id: 'm1', from: DONO, type: 'text', text: { body: '  quanto gastei hoje? ' } },
    { id: 'm2', from: DONO, type: 'audio', audio: { id: 'x' } },
  ] } },
  { field: 'messages', value: { metadata: { phone_number_id: 'P1' }, statuses: [{ id: 's1' }] } },
] }] };
const msgs = extrairMensagens(payload);
assert.equal(msgs.length, 2);
assert.deepEqual(msgs[0], { id: 'm1', from: DONO, tipo: 'text', texto: 'quanto gastei hoje?', phoneId: 'P1' });
assert.equal(msgs[1].tipo, 'audio');
assert.equal(msgs[1].texto, '');
assert.deepEqual(extrairMensagens(null), []);

// CONFIRMO: só a palavra sozinha.
assert.ok(ehConfirmo('CONFIRMO'));
assert.ok(ehConfirmo(' confirmo! '));
assert.ok(!ehConfirmo('não confirmo'));
assert.ok(!ehConfirmo('confirmo amanhã'));

// Formato e corte das mensagens.
assert.equal(paraWhatsApp('## Resumo\n**ROAS 1,2**'), '*Resumo*\n*ROAS 1,2*');
const longo = Array.from({ length: 300 }, (_, i) => `linha ${i} ${'x'.repeat(20)}`).join('\n');
const pedacos = partes(longo, 1000);
assert.ok(pedacos.length > 1 && pedacos.every((p) => p.length <= 1000));
assert.equal(pedacos.join('\n'), longo, 'nada se perde no corte');

console.log('teste-whatsapp-agente: tudo certo');
