'use client';

import { useSearchParams } from 'next/navigation';
import { TELAS } from '@/components/dashboard/telas';

// Uma tela do produto por vez, escolhida no menu lateral (?aba=criativos). As telas vêm da LISTA ÚNICA (telas.tsx),
// as mesmas do Dash Geral, aqui já filtradas por este produto.
// 07/11/2026 (dono): saiu a barra de abas daqui — ela mostrava todas as funções, inclusive as que já tinham saído do menu.
// A navegação é só pelo menu, como na UTMify. As telas fora do menu continuam abrindo pelo link direto (?aba=<chave>).
export function FuncoesDoProduto({ produto }: { produto: string }) {
  const aba = useSearchParams().get('aba') || 'criativos';
  const tela = TELAS.find((t) => t.chave === aba && t.chave !== 'tag') ?? TELAS.find((t) => t.chave === 'criativos');
  return tela ? <div key={tela.chave}>{tela.render(produto)}</div> : null;
}
