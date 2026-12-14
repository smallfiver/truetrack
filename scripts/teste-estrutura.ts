// VALIDAÇÃO APENAS (validateOnly): o Google confere o pedido e NÃO cria nada.
// Testa a estrutura editada (grupo a mais, anúncio a mais, anúncio tirado) e local/idioma escolhidos no painel.
// Uso: npx tsx --env-file=.env.local scripts/teste-estrutura.ts <customerId> <campaignId> [contaDestino]
import { findConnectedAccount } from '@/lib/google-ads-d1';
import { lerModeloCompleto, prepararCopia, criarCopiaCompleta } from '@/lib/google-ads-copia';
import { aplicarEstrutura, aplicarLocais, estruturaDoModelo, locaisDoModelo } from '@/lib/ajustes-copia';
import { corpoCompleto } from '@/lib/corpo-campanha';

async function main() {
  const [cid, camp, para] = process.argv.slice(2);
  const acc = await findConnectedAccount(cid);
  if (!acc) throw new Error('conta não conectada');
  const dest = para ? await findConnectedAccount(para) : acc;
  if (!dest) throw new Error('conta de destino não conectada');
  const lido = await lerModeloCompleto(acc, camp);
  const est = estruturaDoModelo(lido);
  console.log('ORIGINAL:', lido.nome, '· ampliada =', lido.upgradedTargeting, '· local/idioma:', JSON.stringify(locaisDoModelo(lido)));
  console.log('grupos:', est.map((g) => `${g.nome} (${g.anuncios.length} anúncios)`).join(' | '));
  const tentar = async (rotulo: string, montar: () => ReturnType<typeof aplicarEstrutura>['modelo']) => {
    try {
      const modelo = montar();
      const r = await criarCopiaCompleta(dest, modelo, { nome: `validacao-${Date.now()}`, orcamentoDia: lido.orcamentoDia || 100, ativar: false }, { validateOnly: true });
      console.log(`✓ ${rotulo}: ACEITO pelo Google (nada criado) · ${r.grupos} grupo(s), ${r.anuncios} anúncio(s)`);
      return modelo;
    } catch (e) { console.log(`✗ ${rotulo}: ${e instanceof Error ? e.message : e}`); return null; }
  };
  const base = () => prepararCopia(lido, !para, { urlFinal: 'https://exemplo-teste.com/pagina' }).modelo;
  const g0 = est[0];
  // 1) igual à original, só pela estrutura
  await tentar('estrutura igual', () => aplicarEstrutura(base(), { grupos: est.map((g) => ({ de: g.de, nome: g.nome, anuncios: g.anuncios.map((a) => ({ de: a.de, link: a.videoId, nome: a.nome })) })) }).modelo);
  // 2) grupo a mais + anúncio novo + um anúncio tirado
  const m2 = await tentar('grupo a mais, anúncio novo, anúncio tirado', () => aplicarEstrutura(base(), { grupos: [
    { de: g0.de, nome: g0.nome, anuncios: [...g0.anuncios.slice(0, Math.max(1, g0.anuncios.length - 1)).map((a) => ({ de: a.de, link: a.videoId, nome: a.nome })), { link: 'https://youtu.be/dQw4w9WgXcQ', nome: 'AD-NOVO' }] },
    { de: g0.de, nome: g0.nome, anuncios: [{ link: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', nome: 'AD-NOVO' }, { link: 'jNQXAC9IVRw', nome: 'AD-2' }] },
  ] }).modelo);
  if (m2) console.log('   grupos criados:', m2.grupos.map((g) => `${g.nome} [${g.anuncios.map((a) => `${a.nome}:${a.status}`).join(', ')}]`).join(' | '));
  // 3) teste de criativos (cada grupo recebe os criativos) + LATAM em espanhol
  const m3 = await tentar('teste de criativos + LATAM (espanhol)', () => {
    const m = aplicarEstrutura(base(), { grupos: est.map((g) => ({ de: g.de, nome: g.nome, anuncios: [{ link: 'dQw4w9WgXcQ', nome: 'AD59' }, { link: 'jNQXAC9IVRw', nome: 'AD60' }] })) }).modelo;
    aplicarLocais(m, { paises: ['2484', '2032', '2170'], excluir: [], idiomas: ['1003'] });
    return m;
  });
  if (m3) console.log('   ', corpoCompleto(m3).secoes.filter((s) => /Local|Grupo 1 —/.test(s.titulo)).slice(0, 2).map((s) => `${s.titulo}: ${s.linhas.filter((l) => /local|idioma|rede|horário|dispositivo/.test(l)).join('; ')}`).join('\n    '));
  // 4) só Brasil com um país excluído e dois idiomas
  const m4 = await tentar('Brasil + Portugal, excluindo Portugal, 2 idiomas', () => { const m = base(); aplicarLocais(m, { paises: ['2076'], excluir: ['2620'], idiomas: ['1014', '1000'] }); return m; });
  if (m4) console.log('   ', corpoCompleto(m4).secoes.filter((s) => /Local|Grupo 1 —/.test(s.titulo)).slice(0, 2).map((s) => `${s.titulo}: ${s.linhas.filter((l) => /local|idioma|rede|horário/.test(l)).join('; ')}`).join('\n    '));
}
main().catch((e) => { console.error(e); process.exit(1); });
