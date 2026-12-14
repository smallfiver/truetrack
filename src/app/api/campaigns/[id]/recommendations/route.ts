import { NextResponse } from 'next/server';

// Esta rota devolvia uma recomendação INVENTADA ("ROAS acima de 4x — escalar"),
// igual para qualquer campanha, e sem exigir login. Nada no painel a usava.
// As recomendações de verdade saem do veredito da tela de campanhas
// (/api/dashboard/campaigns), calculado em cima das vendas reais.
export async function GET() {
  return NextResponse.json({ error: 'Rota desativada: devolvia dados fictícios.' }, { status: 410 });
}
