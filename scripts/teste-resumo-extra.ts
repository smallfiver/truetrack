// Confere as regras dos blocos extras do Resumo (iguais à UTMify) e, com .env.local, roda com dados reais (só leitura).
//   npx tsx --env-file=.env.local scripts/teste-resumo-extra.ts 2026-11-08
import assert from 'node:assert/strict';
import { lerFiltros, temFiltro, sqlFiltros } from '@/lib/filtros-resumo';
import { metodoDe, posicionamentoDe, agrupar, localDe, agruparGeo, resumoExtra } from '@/lib/resumo-extra';

assert.equal(metodoDe('pix'), 'pix'); assert.equal(metodoDe('credit_card'), 'cartao'); assert.equal(metodoDe('master'), 'cartao');
assert.equal(metodoDe('boleto'), 'boleto'); assert.equal(metodoDe('stripe_link'), 'cartao'); assert.equal(metodoDe('paypal'), 'outros'); assert.equal(metodoDe('none'), 'outros'); assert.equal(metodoDe('google_pay'), 'outros'); assert.equal(metodoDe(null), 'outros');
assert.equal(posicionamentoDe('youtube.com::'), 'youtube.com'); assert.equal(posicionamentoDe('TikTok'), 'TikTok'); assert.equal(posicionamentoDe(null), null);
assert.deepEqual(agrupar([{ chave: 'a', v: 1 }, { chave: 'b', v: 5 }, { chave: 'a', v: 2 }, { chave: null, v: 0 }]).map((f) => `${f.chave}:${f.n}:${f.v}`), ['b:1:5', 'a:2:3', '(sem informação):1:0']);
// Local da venda: visita primeiro; comprador só completa quando é o mesmo país; sem país da visita, vale o do comprador.
assert.deepEqual(localDe({ geo_country: 'br', geo_region: 'Minas Gerais', geo_city: 'Belo Horizonte', customer_country: 'FR', customer_state: 'X' }), { pais: 'BR', estado: 'Minas Gerais', cidade: 'Belo Horizonte' });
assert.deepEqual(localDe({ geo_country: 'BR', geo_region: '', customer_country: 'BR', customer_state: 'SP', customer_city: 'Campinas' }), { pais: 'BR', estado: 'SP', cidade: 'Campinas' });
assert.deepEqual(localDe({ geo_country: 'BR', customer_country: 'FR', customer_state: 'Île-de-France' }), { pais: 'BR', estado: null, cidade: null });
assert.deepEqual(localDe({ geo_country: null, customer_country: 'fr', customer_state: 'Normandie', customer_city: 'Caen' }), { pais: 'FR', estado: 'Normandie', cidade: 'Caen' });
assert.deepEqual(localDe({}), { pais: null, estado: null, cidade: null });
{
  const g = agruparGeo([
    { pais: 'BR', estado: 'MG', cidade: 'BH', v: 10 }, { pais: 'BR', estado: 'MG', cidade: 'BH', v: 5 }, { pais: 'BR', estado: 'SP', cidade: 'Campinas', v: 50 },
    { pais: 'PT', estado: 'MG', cidade: 'BH', v: 1 }, { pais: 'BR', estado: null, cidade: null, v: 2 }, { pais: null, estado: 'X', cidade: 'Y', v: 9 },
  ]);
  assert.deepEqual(g.porEstado.map((f) => `${f.pais}/${f.chave}:${f.n}:${f.v}`), ['BR/MG:2:15', 'BR/SP:1:50', 'BR/(sem estado):1:2', 'PT/MG:1:1']);
  assert.deepEqual(g.porCidade.map((f) => `${f.pais}/${f.estado ?? '-'}/${f.chave}:${f.n}`), ['BR/MG/BH:2', 'BR/SP/Campinas:1', 'BR/-/(sem cidade):1', 'PT/MG/BH:1']);
}
// Filtros do cartão Resumo: sem filtro nada muda; valores "todas/qualquer" e fonte desconhecida são ignorados.
{
  const nada = lerFiltros(new URLSearchParams('range=today&plataforma=google'));
  assert.equal(temFiltro(nada), false); assert.equal(sqlFiltros(nada).sql, '');
  const f = lerFiltros(new URLSearchParams('conta=123&fonte=tiktok&plataforma_venda=Kirvano&tipo=bump'));
  assert.deepEqual(f, { conta: '123', fonte: 'tiktok', plataforma: 'kirvano', tipo: 'bump' });
  assert.deepEqual(sqlFiltros(f).params, ['123', '123', 'kirvano', 'bump']);
  assert.equal(sqlFiltros(f, false).params.length, 3);
  assert.equal(lerFiltros(new URLSearchParams('fonte=orkut&conta=qualquer')).fonte, null);
}
console.log('regras OK');

const dia = process.argv[2];
if (dia) {
  resumoExtra(new URLSearchParams({ from: dia, to: dia })).then((r) => {
    const somaHora = r.porHora.reduce((a, h) => a + h.n, 0);
    assert.equal(somaHora, r.cartoes.vendas, 'vendas por hora devem somar o total');
    assert.equal(r.porDiaSemana.reduce((a, h) => a + h.n, 0), r.cartoes.vendas);
    assert.equal(r.pagamento.reduce((a, f) => a + f.n, 0), r.cartoes.vendas);
    // Estados e cidades somam só as vendas que têm país (as sem país ficam em "Vendas sem país").
    const comPais = r.porPais.filter((f) => f.chave !== '(sem informação)').reduce((a, f) => a + f.n, 0);
    assert.equal(r.porEstado.reduce((a, f) => a + f.n, 0), comPais);
    assert.equal(r.porCidade.reduce((a, f) => a + f.n, 0), comPais);
    console.log(`${dia}: ${r.cartoes.vendas} vendas · bruto R$ ${r.cartoes.bruto.toFixed(2)} · pagamento`, r.pagamento.map((f) => `${f.chave}=${f.n}`).join(' '),
      '· países', r.porPais.slice(0, 4).map((f) => `${f.chave}=${f.n}`).join(' '), '· estados', r.porEstado.slice(0, 3).map((f) => `${f.pais}/${f.chave}=${f.n}`).join(' '), '· gasto/hora R$', r.porHora.reduce((a, h) => a + h.gasto, 0).toFixed(2));
    // Com filtro de fonte, as vendas de cada fonte somam o total (cada venda cai em uma fonte só).
    // uma consulta por vez (D1 leve)
    return ['google', 'tiktok', 'meta', 'sem'].reduce<Promise<Awaited<ReturnType<typeof resumoExtra>>[]>>((p, fo) => p.then(async (acc) => [...acc, await resumoExtra(new URLSearchParams({ from: dia, to: dia, fonte: fo }))]), Promise.resolve([]))
      .then((rs) => {
        const soma = rs.reduce((a, x) => a + x.cartoes.vendas, 0);
        console.log('vendas por fonte (google, tiktok, meta, sem):', rs.map((x) => x.cartoes.vendas).join(' · '));
        assert.equal(soma, r.cartoes.vendas, 'as fontes devem somar o total');
        console.log('dados reais OK');
      });
  }).catch((e) => { console.error(e); process.exit(1); });
}
