import { SEPARADOR_PRINCIPAL, principalNaFrente, type PapelDaConta } from '@/lib/hierarquia-contas';

// O jeito ÚNICO de escrever o nome de uma conta com a principal dela: "PF100 › C1-PF100", a principal em tom mais fraco.
// A conta principal ganha o selo "principal". Em texto puro (<option>, mensagem) use nomeComPrincipal, de lib/hierarquia-contas.

type Papel = Pick<PapelDaConta, 'subconta' | 'principal' | 'grupoNome'> | null | undefined;

export const SeloPrincipal = () => (
  <span className="inline-block ml-1.5 px-1.5 py-0.5 rounded-md text-[10px] leading-tight font-medium whitespace-nowrap align-middle bg-sky-500/15 text-sky-300 ring-1 ring-sky-400/30">principal</span>
);

/** `semPrincipal`: não repete o nome da principal (para quando a linha já está embaixo do título do grupo). */
export function NomeDaConta({ nome, papel, semPrincipal }: { nome: string; papel?: Papel; semPrincipal?: boolean }) {
  const principal = semPrincipal ? null : principalNaFrente(nome, papel);
  return (
    <>
      {principal && <span className="text-zinc-500 font-normal">{principal}{SEPARADOR_PRINCIPAL}</span>}
      {nome}
      {papel?.principal && <SeloPrincipal />}
    </>
  );
}
