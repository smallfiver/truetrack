// TESTE da regra de auto-cadastro de domínio do Script TrueTrack (src/lib/script-truetrack.ts).
//   npx tsx scripts/teste-script-truetrack.ts
// Só dados simulados: não lê nem escreve no banco.
import { chaveDe, decidirDominios, motivoRecusaHost, tagScript } from '@/lib/script-truetrack';
import type { Produto } from '@/lib/produtos';

let falhas = 0, feitos = 0;
function confere(oQue: string, veio: unknown, esperado: unknown) {
  feitos += 1;
  if (JSON.stringify(veio) !== JSON.stringify(esperado)) { falhas += 1; console.log(`✗ ${oQue}\n    veio:     ${JSON.stringify(veio)}\n    esperado: ${JSON.stringify(esperado)}`); }
}

const prod = (id: number, name: string, tokens: string[]): Produto => ({
  id, name, label: name, kind: 'front', position: id, cpaTarget: null, ga4PropertyId: null, vturbPlayers: [], active: true,
  tokens: tokens.map((t, i) => ({ id: id * 100 + i, token: t, type: t.includes('.') ? 'domain' : 'text' })),
});
const genesis = prod(1, 'Protocolo de Gênesis', ['genesis.lovable.app', 'codificadorangelical']);
const outro = prod(2, 'Capítulo Secreto', ['capitulosecreto.com']);
const todos = [genesis, outro];
const det = (hostname: string, pessoas = 5) => ({ hostname, pessoas, ultimo: null });

confere('tag aponta para o Worker com a chave', tagScript('abc123def456ghi789jk'), '<script src="https://track.seudominio.com/t.js?k=abc123def456ghi789jk" async></script>');
confere('acha a chave do produto', chaveDe({ abc123def456ghi789jk: 'Protocolo de Gênesis', xyz: 'Protocolo de Gênesis' }, 'Protocolo de Gênesis'), 'abc123def456ghi789jk');
confere('sem chave', chaveDe({}, 'X'), null);

confere('checkout recusado', motivoRecusaHost('pay.kirvano.com'), 'página de checkout');
confere('preview do Lovable recusado', motivoRecusaHost('id-preview--123.lovable.app'), 'pré-visualização do editor');
confere('IP recusado', motivoRecusaHost('192.168.0.1'), 'endereço local');
confere('o próprio Worker recusado', motivoRecusaHost('track.seudominio.com'), 'o próprio TrueTrack');
confere('domínio normal aceito', motivoRecusaHost('www.minhaoferta.shop'), null);

const r = decidirDominios([
  det('nova-oferta.shop'),
  det('www.genesis.lovable.app'),
  det('codificadorangelical.vercel.app'),
  det('teste-solto.shop', 1),
  det('capitulosecreto.com.br'),
  det('checkout.perfectpay.com.br'),
], genesis, todos);
confere('domínio novo é cadastrado', r[0], { hostname: 'nova-oferta.shop', pessoas: 5, acao: 'cadastrado' });
confere('domínio que já é do produto', r[1].acao, 'ja_tinha');
confere('host já reconhecido por token do produto', r[2].acao, 'ja_tinha');
confere('poucos visitantes: espera', r[3], { hostname: 'teste-solto.shop', pessoas: 1, acao: 'ignorado', motivo: 'só 1 visitante(s) até agora' });
confere('colide com outro produto: não cadastra', r[4].acao === 'ignorado' && String(r[4].motivo).includes('Capítulo Secreto'), true);
confere('checkout nunca vira identificador', r[5].motivo, 'página de checkout');

console.log(falhas ? `\n${falhas} de ${feitos} falharam` : `\n${feitos} conferências OK`);
process.exitCode = falhas ? 1 : 0;
