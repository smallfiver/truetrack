'use client';

import { Clock } from 'lucide-react';
import { AJUDA, LIMITES_MIN, haQuanto, horaBrt, periodoEhHoje } from '@/lib/frescor';
import { useAgora, useFrescor } from '@/lib/useFrescor';

// IDADE DO DADO — uma linha no topo da tela: "Vendas: agora · Google Ads: há 7 min · Contas: há 22 min".
// O tempo anda sozinho. Fica âmbar quando uma fonte passa do esperado (limites em lib/frescor.ts).
// Passe o mouse em cada item para ler de onde ele vem.

const MIN = 60_000;

function Item({ rotulo, valor, alerta, dica, extra }: { rotulo: string; valor: string; alerta?: boolean; dica: string; extra?: string }) {
  return (
    <span title={dica} className="whitespace-nowrap cursor-help">
      {rotulo}: <span className={alerta ? 'text-amber-300' : 'text-zinc-300'}>{valor}</span>
      {extra && <span className="text-amber-300"> · {extra}</span>}
    </span>
  );
}

/**
 * `telaEm`: quando ESTA tela buscou os dados pela última vez (vem do useAutoAtualizar). É a idade das vendas na tela,
 * porque no banco a venda entra na hora. `falhas`/`emPausa` também vêm do gancho. `intervalo` só entra no texto de ajuda.
 * `produto`/`conta`: a idade passa a olhar só as contas daquele produto ou daquela conta.
 */
export function IdadeDoDado({ telaEm, falhas = 0, emPausa = false, intervalo, produto, conta, className = '' }: {
  telaEm: number | null; falhas?: number; emPausa?: boolean; intervalo?: number;
  produto?: string | null; conta?: string | null; className?: string;
}) {
  const agora = useAgora();
  const { leitura } = useFrescor({ produto, conta }, true);
  const f = leitura?.dados;
  const agoraBanco = agora - (leitura?.desvio ?? 0);
  const idade = (iso: string | null) => (iso ? Math.max(0, agoraBanco - Date.parse(iso)) : null);

  // Vendas: no banco entram na hora, então a idade que importa é a do que está na tela.
  const idadeTela = telaEm ? Math.max(0, agora - telaEm) : null;
  const dicaVendas = [
    AJUDA.vendas,
    intervalo ? `Esta tela busca de novo sozinha a cada ${Math.round(intervalo / 1000)} s.` : '',
    f ? `Última venda gravada: ${horaBrt(f.vendas.ultimaVenda)}. Último aviso da plataforma: ${horaBrt(f.vendas.ultimoAviso)}.` : '',
    falhas > 0 ? 'Não consegui atualizar agora: o que está na tela é o dado antigo. Tento de novo sozinho.' : '',
    falhas === 0 && emPausa ? 'A atualização espera você parar de mexer (ou fechar a janela aberta).' : '',
  ].filter(Boolean).join(' ');

  const idadeGasto = f ? idade(f.gasto.em) : null;
  const semConta = !!f && f.gasto.contasAtivas === 0;
  const gastoVelho = !semConta && !!f && (idadeGasto == null || idadeGasto > LIMITES_MIN.gasto * MIN);
  const dicaGasto = [
    AJUDA.gasto,
    f && !semConta ? `Última leitura: ${horaBrt(f.gasto.em)}.` : '',
    semConta ? 'Nenhuma conta ativa aqui para ler.' : '',
    gastoVelho ? 'Passou do esperado: o monitor pode ter parado.' : '',
    f && f.gasto.atrasadas > 0
      ? `${f.gasto.atrasadas} conta(s) ativa(s) sem leitura há mais de ${LIMITES_MIN.contaAtrasada / 60} h: ${f.gasto.quais.join(', ')}${f.gasto.atrasadas > f.gasto.quais.length ? '…' : ''}.`
      : '',
  ].filter(Boolean).join(' ');

  const idadeContas = f ? idade(f.contas.em) : null;
  const contasVelho = !semConta && !!f && (idadeContas == null || idadeContas > LIMITES_MIN.contas * MIN);
  const dicaContas = [
    AJUDA.contas,
    f && !semConta ? `Última leitura: ${horaBrt(f.contas.em)}.` : '',
    contasVelho ? 'Passou do esperado: o monitor pode ter parado.' : '',
    f && f.contas.nuncaLidas > 0 ? `${f.contas.nuncaLidas} conta(s) conectada(s) nunca foram lidas pelo monitor: o gasto delas não aparece aqui.` : '',
  ].filter(Boolean).join(' ');

  const txt = (ms: number | null, vazio: string) => (ms == null ? vazio : haQuanto(ms));

  return (
    <div className={`flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] text-zinc-500 ${className}`}>
      <Clock className="w-3 h-3 shrink-0" aria-hidden />
      <Item
        rotulo="Vendas" valor={txt(idadeTela, '…')} dica={dicaVendas}
        alerta={falhas > 0 || (idadeTela != null && idadeTela > LIMITES_MIN.tela * MIN)}
        extra={falhas > 0 ? 'não atualizou' : undefined}
      />
      <span aria-hidden>·</span>
      <Item rotulo="Google Ads" valor={!f ? '…' : semConta ? 'sem conta ativa' : txt(idadeGasto, 'sem leitura')} alerta={gastoVelho} dica={dicaGasto} />
      <span aria-hidden>·</span>
      <Item rotulo="Contas" valor={!f ? '…' : semConta ? 'sem conta ativa' : txt(idadeContas, 'sem leitura')} alerta={contasVelho} dica={dicaContas} />
    </div>
  );
}

/**
 * Etiqueta pequena para pôr ao lado de lucro, ROAS ou CPA de HOJE: "gasto de há 12 min".
 * Só aparece quando o período é hoje e o gasto do Google está atrás das vendas (que entram na hora).
 */
export function EtiquetaGasto({ periodo, produto, conta, className = '' }: { periodo: string; produto?: string | null; conta?: string | null; className?: string }) {
  const agora = useAgora();
  const { leitura } = useFrescor({ produto, conta });
  const em = leitura?.dados.gasto.em;
  if (!leitura || !em || !periodoEhHoje(periodo)) return null;
  const idade = agora - leitura.desvio - Date.parse(em);
  if (!(idade >= LIMITES_MIN.etiqueta * MIN)) return null;
  const velho = idade > LIMITES_MIN.gasto * MIN;
  return (
    <span
      title={`As vendas deste número são de agora; o gasto do Google é o da última leitura (${horaBrt(em)}). Até a próxima leitura, lucro, ROAS e CPA de hoje podem parecer melhores do que são.`}
      className={`inline-block text-[10px] leading-tight whitespace-nowrap cursor-help ${velho ? 'text-amber-300' : 'text-amber-200/70'} ${className}`}
    >
      gasto de {haQuanto(idade)}
    </span>
  );
}
