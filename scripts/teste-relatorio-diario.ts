// SÓ LEITURA. Confere o Relatório diário (tela Relatórios, igual UTMify) com os números reais do D1.
//   npx tsx --env-file=.env.local scripts/teste-relatorio-diario.ts 2026-11-03 2026-11-09
import assert from 'node:assert/strict';
import { relatorioDiario } from '@/lib/relatorio-diario';

async function main() {
  const [from = '2026-11-03', to = '2026-11-09'] = process.argv.slice(2);
  const r = await relatorioDiario(new URLSearchParams({ from, to }));
  const brl = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  let vendas = 0, bruto = 0, taxa = 0, gastos = 0, despesas = 0;
  for (const d of r.dias) {
    assert.match(d.data, /^\d{4}-\d{2}-\d{2}$/);
    assert.ok(d.vendas >= 0 && d.bruto >= 0 && d.taxa >= 0 && d.gastos >= 0, `valor negativo em ${d.data}`);
    assert.ok(d.taxa <= d.bruto + 0.01 || d.vendas === 0, `taxa maior que a venda em ${d.data}`);
    vendas += d.vendas; bruto += d.bruto; taxa += d.taxa; gastos += d.gastos; despesas += d.despesas ?? 0;
    console.log(`${d.data}  vendas ${String(d.vendas).padStart(3)}  bruto ${brl(d.bruto).padStart(13)}  líquido ${brl(d.bruto - d.taxa).padStart(13)}  gasto ${brl(d.gastos).padStart(12)}  desp ${brl(d.despesas ?? 0).padStart(10)}  IC ${d.checkouts ?? 'N/A'}`);
  }
  const dias = new Set(r.dias.map((d) => d.data));
  assert.equal(dias.size, r.dias.length, 'dia repetido');
  console.log(`\nTOTAL ${r.dias.length} dias: ${vendas} vendas · bruto ${brl(bruto)} · líquido ${brl(bruto - taxa)} · gasto ${brl(gastos)} · despesas ${brl(despesas)} · lucro ${brl(bruto - taxa - gastos - despesas)}`);
  console.log(`${r.contas.length} contas no filtro.`);

  // Filtro de conta: a conta nunca pode ter mais gasto/vendas que o total.
  const conta = r.contas[0]?.id;
  if (conta) {
    const rc = await relatorioDiario(new URLSearchParams({ from, to, conta }));
    const g = rc.dias.reduce((s, d) => s + d.gastos, 0), v = rc.dias.reduce((s, d) => s + d.vendas, 0);
    assert.ok(g <= gastos + 0.01 && v <= vendas, 'conta com mais que o total');
    assert.ok(rc.dias.every((d) => d.despesas === null && d.checkouts === null), 'com conta, despesas e IC devem ser N/A');
    console.log(`Conta ${conta}: ${v} vendas · gasto ${brl(g)} (ok, dentro do total)`);
  }
  console.log('OK');
}

main().catch((e) => { console.error(e); process.exit(1); });
