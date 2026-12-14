'use client';

import { useEffect, useMemo, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { fetchAuthJson } from '@/lib/auth';
import { inp } from '@/lib/ui';
import { AtualizadoHa, btnPrincipal, cartao, CabecalhoCartao, rotuloFiltro } from '@/components/dashboard/PecasUtmify';
import { MenuBlocos, useBlocos } from '@/components/dashboard/MenuBlocos';
import { FilaDoDia } from '@/components/dashboard/FilaDoDia';
import type { EscalaResposta, EscalaProduto, Bloco } from '@/lib/escala-horario';
import type { PublicoResposta, PublicoProduto, LinhaPublico } from '@/lib/escala-publico';

// SEÇÃO "ESCALA" no desenho da UTMify (09/11/2026), em 2 blocos que se ligam/desligam (guardado no navegador):
//   1) Fila do dia: escalar · segurar · cortar · corrigir, com o porquê (FilaDoDia + src/lib/escala-sugestao.ts);
//   2) Horários e público por oferta: onde e quando cada oferta vende e quem compra. Só texto e tabelas, sem gráfico, sem veredito.
// Cada oferta traz as mesmas linhas: mais vende · mais barato · evitar · melhor/pior dia · orçamento · quem compra · idade · aparelho.
// Horários na hora LOCAL do mercado (com o equivalente em Brasília). Sem amostra, não inventa padrão: diz que a amostra é pequena.
const brl = (v: number) => 'R$ ' + Math.round(v).toLocaleString('pt-BR');
const cpaTxt = (v: number | null) => (v == null ? '—' : brl(v));
const roasTxt = (v: number | null | undefined) => (v == null || !isFinite(v) ? '—' : v.toFixed(2).replace('.', ',') + 'x');
const hh = (n: number) => String(((n % 24) + 24) % 24).padStart(2, '0') + 'h';
const pct = (v: number) => Math.round(v * 100) + '%';
const hojeBrt = () => new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 10);
const somaDias = (d: string, n: number) => new Date(Date.parse(d + 'T00:00:00Z') + n * 86400_000).toISOString().slice(0, 10);
const NOME_DOW: Record<number, string> = { 1: 'segunda', 2: 'terça', 3: 'quarta', 4: 'quinta', 5: 'sexta', 6: 'sábado', 0: 'domingo' };
const DIAS_SEMANA = [['Seg', 1], ['Ter', 2], ['Qua', 3], ['Qui', 4], ['Sex', 5], ['Sáb', 6], ['Dom', 0]] as const;
const PERIODOS: [string, number][] = [['Hoje', 1], ['3 dias', 3], ['7 dias', 7], ['30 dias', 30], ['90 dias', 90]];
const MIN_CONV = 15;   // abaixo disso não se crava horário nem dia
const MIN_PUBLICO = 10;

function agora(tz: string) {
  const d = new Date();
  const hora = Number(new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', hourCycle: 'h23' }).format(d)) % 24;
  return { hora, txt: new Intl.DateTimeFormat('pt-BR', { timeZone: tz, hour: '2-digit', minute: '2-digit' }).format(d) };
}
const diffBrt = (tz: string) => (((agora(tz).hora - agora('America/Sao_Paulo').hora) % 24) + 24) % 24;
const janela = (p: EscalaProduto, b: Bloco) => `${hh(b.ini)}–${hh(b.fim)}`;
const janelaBrt = (p: EscalaProduto, b: Bloco) => { const d = diffBrt(p.tz); return `${hh(b.ini - d)}–${hh(b.fim - d)}`; };
const naoBrasil = (p: EscalaProduto) => p.tz !== 'America/Sao_Paulo';

function Linha({ rotulo, children }: { rotulo: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[92px_1fr] gap-x-3 text-[12px] leading-snug py-1 border-t border-white/[0.05] first:border-t-0">
      <span className="text-zinc-500">{rotulo}</span>
      <span className="text-zinc-200 min-w-0">{children}</span>
    </div>
  );
}
const Dim = ({ children }: { children: React.ReactNode }) => <span className="text-zinc-500">{children}</span>;
const Forte = ({ children }: { children: React.ReactNode }) => <b className="text-zinc-50 font-semibold">{children}</b>;

/** "Mulher 62% (CPA R$ 95) · Homem 38% (CPA R$ 140)": participação nas conversões, maiores primeiro. */
function Participacao({ linhas, top }: { linhas: LinhaPublico[]; top?: number }) {
  const total = linhas.reduce((s, l) => s + l.conv, 0);
  const ordenadas = [...linhas].filter((l) => l.conv > 0).sort((a, b) => b.conv - a.conv).slice(0, top ?? 99);
  return (
    <>
      {ordenadas.map((l, i) => (
        <span key={l.key}>{i > 0 && <Dim> · </Dim>}<Forte>{l.label}</Forte> {pct(l.conv / total)} <Dim>(CPA {cpaTxt(l.gasto / l.conv)})</Dim></span>
      ))}
    </>
  );
}

function Delta({ atual, ant, menorMelhor = false, fmt }: { atual: number | null; ant: number | null; menorMelhor?: boolean; fmt: (v: number) => string }) {
  if (atual == null || ant == null || ant === 0) return null;
  const var_ = (atual - ant) / ant;
  if (Math.abs(var_) < 0.03) return <span className="text-zinc-500 text-[11px]"> = {fmt(ant)}</span>;
  const melhor = menorMelhor ? var_ < 0 : var_ > 0;
  return <span className={`text-[11px] ${melhor ? 'text-[#4ade80]' : 'text-red-400'}`}> {var_ > 0 ? '▲' : '▼'} {Math.abs(Math.round(var_ * 100))}% <span className="text-zinc-500">(antes {fmt(ant)})</span></span>;
}

function Tabela({ cab, linhas }: { cab: string[]; linhas: (string | number)[][] }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-[11px] tabular-nums">
        <thead><tr className="text-zinc-500">{cab.map((c, i) => <th key={c} className={`font-medium py-1 ${i === 0 ? 'text-left' : 'text-right'} pr-3 last:pr-0`}>{c}</th>)}</tr></thead>
        <tbody>
          {linhas.map((l, r) => (
            <tr key={r} className="border-t border-white/[0.05] text-zinc-300">
              {l.map((c, i) => <td key={i} className={`py-1 pr-3 last:pr-0 ${i === 0 ? 'text-left text-zinc-200' : 'text-right'}`}>{c}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Oferta({ p, ant, pub, hoje, sozinha }: { p: EscalaProduto; ant: EscalaProduto | null; pub: PublicoProduto | null | undefined; hoje: boolean; sozinha: boolean }) {
  const [aberto, setAberto] = useState(false);
  const a = agora(p.tz);
  const amostra = p.conv >= MIN_CONV;
  const porConv = [...p.blocos].filter((b) => b.conv > 0).sort((x, y) => y.conv - x.conv);
  const barato = [...p.blocos].filter((b) => b.conv >= 3 && b.cpa != null).sort((x, y) => (x.cpa as number) - (y.cpa as number))[0];
  const dias = p.semana.filter((s) => s.gasto > 0);
  const melhorDia = [...dias].filter((s) => s.conv >= 3 && s.roas != null).sort((x, y) => (y.roas as number) - (x.roas as number))[0];
  const piorDia = [...dias].filter((s) => s.gasto >= 60 && s.roas != null && s !== melhorDia).sort((x, y) => (x.roas as number) - (y.roas as number))[0];
  const bate = p.orcamento.bateHora;
  const pubConv = (l: LinhaPublico[] | undefined) => (l || []).reduce((s, x) => s + x.conv, 0);
  const genero = pub?.genero.filter((l) => l.key !== 'UNDETERMINED') || [];
  const idade = pub?.idade.filter((l) => l.key !== 'AGE_RANGE_UNDETERMINED') || [];
  const temPub = (l: LinhaPublico[]) => pubConv(l) >= MIN_PUBLICO;
  const descompasso = p.vendasReais > 0 ? p.conv > p.vendasReais * 1.5 : p.conv >= 10;

  return (
    <div className={`rounded-md border border-[#3b4253] bg-[#161D31]/40 p-4 min-w-0 ${sozinha ? 'max-w-[980px]' : ''}`}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 pb-2">
        <div className="min-w-0">
          <p className="text-[15px] font-semibold text-zinc-100 truncate">{p.label}</p>
          <p className="text-[11px] text-zinc-500">{p.flag} {p.mercado} · agora {a.txt}</p>
        </div>
        <p className="text-[12px] text-zinc-300 tabular-nums">
          <Forte>{brl(p.gasto)}</Forte> gasto · <Forte>{Math.round(p.conv)}</Forte> conv · CPA <Forte>{cpaTxt(p.cpa)}</Forte>
          <Delta atual={p.cpa} ant={ant?.cpa ?? null} menorMelhor fmt={brl} /> · ROAS <Forte>{roasTxt(p.roas)}</Forte>
          <Delta atual={p.roas} ant={ant?.roas ?? null} fmt={roasTxt} />
        </p>
      </div>

      <div>
        {amostra ? (
          <>
            <Linha rotulo="Mais vende">
              {porConv.slice(0, 2).map((b, i) => (
                <span key={b.ini}>{i > 0 && <Dim> · </Dim>}<Forte>{janela(p, b)}</Forte> <Dim>({Math.round(b.conv)} conv)</Dim></span>
              ))}
              {naoBrasil(p) && porConv[0] && <Dim> · {p.mercado} · em Brasília {janelaBrt(p, porConv[0])}{porConv[1] ? ` e ${janelaBrt(p, porConv[1])}` : ''}</Dim>}
            </Linha>
            {barato && <Linha rotulo="Mais barato"><Forte>{janela(p, barato)}</Forte> <Dim>· CPA {cpaTxt(barato.cpa)} contra {cpaTxt(p.cpa)} do período</Dim></Linha>}
            {p.frias.length > 0 && (
              <Linha rotulo="Evitar">
                {p.frias.map((i, k) => <span key={i}>{k > 0 && <Dim> · </Dim>}<Forte>{janela(p, p.blocos[i])}</Forte> <Dim>(gastou {brl(p.blocos[i].gasto)}, {Math.round(p.blocos[i].conv)} conv)</Dim></span>)}
              </Linha>
            )}
            {!hoje && melhorDia && <Linha rotulo="Melhor dia"><Forte>{NOME_DOW[melhorDia.dow]}</Forte> <Dim>· ROAS {roasTxt(melhorDia.roas)}, {Math.round(melhorDia.conv)} conv</Dim></Linha>}
            {!hoje && piorDia && <Linha rotulo="Pior dia"><Forte>{NOME_DOW[piorDia.dow]}</Forte> <Dim>· ROAS {roasTxt(piorDia.roas)}, gastou {brl(piorDia.gasto)}</Dim></Linha>}
            {bate != null && p.orcamento.diasTotal > 0 && p.orcamento.diasBateu / p.orcamento.diasTotal >= 0.5 && (
              <Linha rotulo="Orçamento">acaba por volta das <Forte>{hh(bate)}</Forte> <Dim>{p.mercado} · em {p.orcamento.diasBateu} de {p.orcamento.diasTotal} dias</Dim></Linha>
            )}
          </>
        ) : (
          <Linha rotulo="Horários"><Dim>Amostra pequena ({Math.round(p.conv)} conversões, preciso de {MIN_CONV}). Escolha 30 ou 90 dias.</Dim></Linha>
        )}

        {pub === undefined ? (
          <Linha rotulo="Quem compra"><Dim>carregando…</Dim></Linha>
        ) : temPub(genero) ? (
          <>
            <Linha rotulo="Quem compra"><Participacao linhas={genero} /></Linha>
            {temPub(idade) && <Linha rotulo="Idade"><Participacao linhas={idade} top={3} /></Linha>}
            {pub && temPub(pub.aparelho) && <Linha rotulo="Aparelho"><Participacao linhas={pub.aparelho} top={2} /></Linha>}
          </>
        ) : (
          <Linha rotulo="Quem compra"><Dim>{pub ? 'Sem público suficiente neste período (o Google não abre gênero/idade em algumas campanhas ou há poucas conversões).' : 'sem dado de público'}</Dim></Linha>
        )}
        {descompasso && <Linha rotulo="Atenção"><span className="text-amber-300">O Google contou {Math.round(p.conv)} conversões, mas só {p.vendasReais} venda(s) rastreada(s). Confira o rastreamento antes de confiar nestes números.</span></Linha>}
      </div>

      <button onClick={() => setAberto(!aberto)} className="mt-2 flex items-center gap-1 text-[11px] text-zinc-500 hover:text-zinc-300 cursor-pointer">
        Ver tabelas <ChevronDown className={`w-3 h-3 transition-transform ${aberto ? 'rotate-180' : ''}`} />
      </button>
      {aberto && (
        <div className="mt-2 space-y-4">
          <Tabela
            cab={['Janela (' + p.mercado + ')', ...(naoBrasil(p) ? ['Brasília'] : []), 'Conv', 'Gasto', 'CPA', 'ROAS']}
            linhas={p.blocos.map((b) => [janela(p, b), ...(naoBrasil(p) ? [janelaBrt(p, b)] : []), Math.round(b.conv), brl(b.gasto), cpaTxt(b.cpa), roasTxt(b.roas)])}
          />
          {!hoje && <Tabela cab={['Dia da semana', 'Conv', 'Gasto', 'CPA', 'ROAS']} linhas={[1, 2, 3, 4, 5, 6, 0].map((n) => p.semana.find((s) => s.dow === n)).filter((s) => !!s && s.gasto > 0).map((s) => [NOME_DOW[s!.dow], Math.round(s!.conv), brl(s!.gasto), cpaTxt(s!.cpa), roasTxt(s!.roas)])} />}
          {!hoje && p.dias.length > 1 && <Tabela cab={['Dia', 'Conv', 'Gasto', 'CPA', 'ROAS']} linhas={[...p.dias].reverse().slice(0, 14).map((x) => [`${x.data.slice(8, 10)}/${x.data.slice(5, 7)} ${NOME_DOW[x.dow].slice(0, 3)}${x.parcial ? ' (hoje)' : ''}`, Math.round(x.conv), brl(x.gasto), cpaTxt(x.cpa), roasTxt(x.roas)])} />}
          {pub && pub.idade.length > 0 && <Tabela cab={['Idade', 'Conv', 'Gasto', 'CPA', 'ROAS']} linhas={pub.idade.map((l) => [l.label, Math.round(l.conv), brl(l.gasto), l.conv > 0 ? cpaTxt(l.gasto / l.conv) : '—', l.gasto > 0 ? roasTxt(l.valor / l.gasto) : '—'])} />}
        </div>
      )}
    </div>
  );
}

const chip = (ativo: boolean) => `h-[30px] px-3 rounded-[5px] text-[12px] cursor-pointer whitespace-nowrap ${ativo ? 'bg-[#005AE3] text-white' : 'text-[#b4b7bd] hover:text-white bg-[#343d55]'}`;
const BLOCOS = [{ id: 'fila', rotulo: 'Fila do dia (escalar · segurar · cortar)' }, { id: 'ofertas', rotulo: 'Horários e público por oferta' }];

export function EscalaConteudo({ produtoFixo = null }: { produtoFixo?: string | null }) {
  const [dias, setDias] = useState<number | 'custom'>(7);
  const [de, setDe] = useState(() => somaDias(hojeBrt(), -6));
  const [ate, setAte] = useState(hojeBrt);
  const [dow, setDow] = useState<number[]>([]);
  const [h, setH] = useState<EscalaResposta | null>(null);
  const [ant, setAnt] = useState<EscalaResposta | null>(null);
  const [pub, setPub] = useState<PublicoResposta | null | undefined>(undefined);
  const [erro, setErro] = useState<string | null>(null);
  const [carregando, setCarregando] = useState(false);
  const [atualizadoEm, setAtualizadoEm] = useState<Date | null>(null);
  const blocos = useBlocos('escala', BLOCOS);

  const { desde, fim } = useMemo(() => {
    if (dias === 'custom') return { desde: de <= ate ? de : ate, fim: ate };
    return { desde: somaDias(hojeBrt(), -(dias - 1)), fim: hojeBrt() };
  }, [dias, de, ate]);
  const n = Math.round((Date.parse(fim) - Date.parse(desde)) / 86400_000) + 1;
  const antDe = somaDias(desde, -n), antAte = somaDias(desde, -1);

  const carregar = () => {
    setCarregando(true); setErro(null); setPub(undefined);
    const q = (from: string, to: string, extra = '') => `from=${from}&to=${to}${dow.length ? '&dow=' + dow.join(',') : ''}${produtoFixo ? '&product_id=' + encodeURIComponent(produtoFixo) : ''}${extra}`;
    const base = '/api/dashboard/escala-horario?';
    Promise.all([
      fetchAuthJson<EscalaResposta>(base + q(desde, fim)).then(setH),
      fetchAuthJson<EscalaResposta>(base + q(antDe, antAte)).then(setAnt).catch(() => setAnt(null)),
    ]).then(() => setAtualizadoEm(new Date())).catch((e) => setErro(String(e?.message || e))).finally(() => setCarregando(false));
    fetchAuthJson<PublicoResposta>(`/api/dashboard/escala-publico?from=${desde}&to=${fim}${produtoFixo ? '&product_id=' + encodeURIComponent(produtoFixo) : ''}`).then(setPub).catch(() => setPub(null));
  };
  useEffect(() => { carregar(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [desde, fim, dow.join(','), produtoFixo]);

  const visiveis = (h?.produtos || []).filter((p) => produtoFixo || p.conv > 0 || p.gasto >= 50).sort((x, y) => y.gasto - x.gasto);
  // Comparação só vale se o período anterior tem dado por hora guardado de ponta a ponta.
  const antOk = !!ant && !!h?.dadosDesde && antDe >= h.dadosDesde;
  const hoje = dias === 1;
  const alternarDia = (d: number) => setDow((x) => (x.includes(d) ? x.filter((y) => y !== d) : [...x, d]));
  const igual = (a: number[], b: number[]) => a.length === b.length && a.every((x) => b.includes(x));

  return (
    <div className="space-y-6">
      <div className={cartao}>
        <CabecalhoCartao titulo="Escala" subtitulo="Use essa tela para decidir o que escalar, segurar ou cortar hoje, e onde e quando cada oferta vende.">
          <MenuBlocos todos={BLOCOS} ligados={blocos.ligados} onTrocar={blocos.trocar} />
        </CabecalhoCartao>
      </div>

      {blocos.tem('fila') && <FilaDoDia produtoFixo={produtoFixo} />}

      {blocos.tem('ofertas') && (
      <div className={cartao}>
        <CabecalhoCartao titulo="Horários e público por oferta" dica="Conversões e gasto por hora guardados pelo monitor (Google). Público: gênero, idade e aparelho do Google. Quando a venda real não bate com o Google, aparece em Atenção.">
          <AtualizadoHa quando={atualizadoEm} />
          <button onClick={carregar} disabled={carregando} className={btnPrincipal}>{carregando ? 'Atualizando…' : 'Atualizar'}</button>
        </CabecalhoCartao>
        <div className="space-y-4 px-[18px] pt-[14px] pb-6">
          <div className="flex flex-wrap items-end gap-x-7 gap-y-4">
            <label className="space-y-1.5 min-w-[200px]"><span className={rotuloFiltro}>Período de Visualização</span>
              <select value={String(dias)} onChange={(e) => setDias(e.target.value === 'custom' ? 'custom' : Number(e.target.value))} className={`${inp} w-full cursor-pointer`}>
                {PERIODOS.map(([nome, d]) => <option key={d} value={d}>{nome}</option>)}
                <option value="custom">Datas…</option>
              </select>
            </label>
            {dias === 'custom' && (
              <div className="flex items-end gap-2">
                <label className="space-y-1.5"><span className={rotuloFiltro}>De</span><input type="date" value={de} max={ate} onChange={(e) => setDe(e.target.value)} className={`${inp} [color-scheme:dark]`} /></label>
                <label className="space-y-1.5"><span className={rotuloFiltro}>Até</span><input type="date" value={ate} min={de} max={hojeBrt()} onChange={(e) => setAte(e.target.value)} className={`${inp} [color-scheme:dark]`} /></label>
              </div>
            )}
            <div className="space-y-1.5 min-w-0"><span className={rotuloFiltro}>Dias da semana</span>
              <div className="flex flex-wrap items-center gap-1">
                <button onClick={() => setDow([])} className={chip(dow.length === 0)}>Todos</button>
                <button onClick={() => setDow([1, 2, 3, 4, 5])} className={chip(igual(dow, [1, 2, 3, 4, 5]))}>Úteis</button>
                <button onClick={() => setDow([0, 6])} className={chip(igual(dow, [0, 6]))}>Fim de semana</button>
                <span className="w-px h-4 bg-[#3b4253] mx-1" />
                {DIAS_SEMANA.map(([nome, d]) => <button key={d} onClick={() => alternarDia(d)} className={chip(dow.includes(d) && !igual(dow, [1, 2, 3, 4, 5]) && !igual(dow, [0, 6]))}>{nome}</button>)}
              </div>
            </div>
          </div>
          <p className="text-[12px] text-[#676d7d]">
            {desde === fim ? desde : `${desde} a ${fim}`}{dow.length ? ' (dias filtrados)' : ''} · horários na hora do mercado{antOk ? ' · setas comparam com os ' + n + ' dias anteriores' : ''}
            {h?.dadosDesde ? ` · dados por hora desde ${h.dadosDesde}` : ''}{hoje ? ' · hoje é parcial: as conversões do dia ainda estão chegando' : ''}
          </p>

      {erro && <p className="text-xs text-red-400">{erro}</p>}
      {!h && !erro && <p className="text-xs text-zinc-500">Carregando…</p>}
      {h?.semDados && <p className="text-xs text-amber-300">{h.nota}</p>}
      {h && !h.semDados && visiveis.length === 0 && <p className="text-xs text-zinc-500">Nenhuma oferta com gasto neste período.</p>}
      {pub?.erros && pub.erros.length > 0 && <p className="text-[11px] text-zinc-600">Público indisponível em {pub.erros.length} conta(s) agora.</p>}

      <div className={produtoFixo ? '' : 'grid gap-3 grid-cols-[repeat(auto-fill,minmax(520px,1fr))]'}>
        {visiveis.map((p) => (
          <Oferta key={p.produto} p={p} ant={antOk ? (ant?.produtos.find((x) => x.produto === p.produto) || null) : null}
            pub={pub === undefined ? undefined : pub === null ? null : (pub.produtos.find((x) => x.produto === p.produto) || null)} hoje={hoje} sozinha={!!produtoFixo} />
        ))}
      </div>
        </div>
      </div>
      )}
    </div>
  );
}
