'use client';

import { useEffect, useRef, useState } from 'react';
import { X, Loader2, CheckCircle2, XCircle } from 'lucide-react';
import { fetchAuthJson } from '@/lib/auth';
import { post } from '@/lib/ui';
import { MERCADOS, achaMercado } from '@/lib/mercados';

// ESCALAR: os três jeitos que o gestor já usa, num lugar só.
//   Subir orçamento  (+20% · +50% · dobrar)       muda o orçamento diário no Google, com aviso do antes e depois
//   Duplicar aqui    (N cópias na mesma conta)    cópias PAUSADAS pela mesma rota de duplicar
//   Lateralizar      (mesmo criativo em outras contas)
// Tudo fica registrado (tabela de escalas) e o monitor volta em 24 h e 3 dias para dizer, no grupo, se a escala manteve o resultado.
export type CampEscala = { id: string; name: string; daily_budget: number; product_id: string | null; account_name: string; veredito?: string; roas?: number };
export type ModoEscala = 'orcamento' | 'duplicar' | 'lateralizar' | 'agenda';
type Modo = ModoEscala;
type Conta = { customerId: string; label: string; temTag: boolean };
type Linha = { chave: string; texto: string; estado: 'andando' | 'ok' | 'erro'; escalaId?: number };
const brl = (v: number) => 'R$ ' + Math.round(v).toLocaleString('pt-BR');
const PASSOS: { rotulo: string; fator: number; forte: boolean }[] = [{ rotulo: '+20%', fator: 1.2, forte: false }, { rotulo: '+50%', fator: 1.5, forte: true }, { rotulo: 'Dobrar (×2)', fator: 2, forte: true }];
const horas = (iso: string) => Math.max(0, Math.round((Date.now() - new Date(iso.replace(' ', 'T') + 'Z').getTime()) / 3600_000));

export function EscalarCampanhas({ campanhas, modoInicial = 'orcamento', onFechar, onFeito, aviso }: { campanhas: CampEscala[]; modoInicial?: ModoEscala; onFechar: () => void; onFeito: () => void; aviso: (tipo: 'ok' | 'erro', titulo: string, detalhe?: string) => void }) {
  const [modo, setModo] = useState<Modo>(modoInicial);
  const [fator, setFator] = useState(1.2);
  const [copias, setCopias] = useState(1);
  const [orcCopia, setOrcCopia] = useState('');
  // Outro mercado (opcional): troca país e idioma da cópia e traduz os textos dos anúncios (só Demand Gen)
  const [mercado, setMercado] = useState('');
  const [traduzir, setTraduzir] = useState(true);
  const [urlFinal, setUrlFinal] = useState('');
  const mercadoSel = achaMercado(mercado);
  // Agenda de orçamento por horário (o monitor aplica na hora marcada; hora de Brasília)
  const [pctAg, setPctAg] = useState(20);
  const [horaIni, setHoraIni] = useState(10);
  const [horaFim, setHoraFim] = useState(13);
  const [diasAg, setDiasAg] = useState<Set<number>>(new Set());   // vazio = todos os dias (0 = domingo)
  const [regras, setRegras] = useState<Record<string, { id: number; base: number; boost: number; hora_ini: number; hora_fim: number; ativo: number; estado: string }>>({});
  const [sugestao, setSugestao] = useState<{ ini: number; fim: number; texto: string } | null>(null);
  const [ativar, setAtivar] = useState(false);           // padrão: as cópias nascem PAUSADAS para você revisar
  const [criarTag, setCriarTag] = useState(true);        // criar a tag nativa (META COMPRA) nas contas que ainda não têm
  const [corpo, setCorpo] = useState<{ corpo: { secoes: { titulo: string; linhas: string[] }[] }; avisos: string[] } | null>(null);   // a campanha por dentro
  const [lendoCorpo, setLendoCorpo] = useState(false);
  const [mostrarCorpo, setMostrarCorpo] = useState(false);
  const [verCamp, setVerCamp] = useState(0);             // qual das campanhas selecionadas a prévia mostra
  const [erroCorpo, setErroCorpo] = useState<string | null>(null);
  const [contas, setContas] = useState<Conta[]>([]);
  const [destSel, setDestSel] = useState<Set<string>>(new Set());
  const [qtd, setQtd] = useState('3');
  const [recentes, setRecentes] = useState<Record<string, { tipo: string; quando: string; usuario: string }>>({});
  const [linhas, setLinhas] = useState<Linha[]>([]);
  const [ocupado, setOcupado] = useState(false);
  const [confirmando, setConfirmando] = useState(false);
  const feitas = useRef<Linha[]>([]);
  const marcar = (l: Linha) => { feitas.current = [...feitas.current.filter((x) => x.chave !== l.chave), l]; setLinhas(feitas.current); };

  const semProduto = campanhas.filter((c) => !c.product_id);
  const total = copias * campanhas.length;

  useEffect(() => {
    fetchAuthJson<{ recentes: typeof recentes }>(`/api/dashboard/escalas?campanhas=${encodeURIComponent(campanhas.map((c) => c.id).join(','))}`).then((d) => setRecentes(d.recentes || {})).catch(() => {});
    const prod = campanhas.find((c) => c.product_id)?.product_id;
    if (prod) fetchAuthJson<{ contas: Conta[] }>(`/api/products/duplicar-campanha?product_id=${encodeURIComponent(prod)}`).then((d) => setContas(d.contas || [])).catch(() => {});
  }, [campanhas]);

  const novoOrc = (c: CampEscala) => Math.round(c.daily_budget * fator);
  const orcNum = orcCopia.trim() ? Number(orcCopia.replace(',', '.')) : null;
  const orcInvalido = orcNum != null && !(orcNum >= 1);
  const alvos = contas.filter((k) => destSel.has(k.customerId));
  const pronto = !ocupado && (modo === 'agenda' ? campanhas.length > 0 && horaIni !== horaFim : modo === 'orcamento' ? campanhas.length > 0 : semProduto.length === 0 && !orcInvalido && (modo === 'duplicar' ? total >= 1 && total <= 30 : alvos.length > 0 && alvos.length * campanhas.length <= 30));
  const forte = fator > 1.2;

  async function aplicarOrcamento() {
    setOcupado(true); feitas.current = []; setLinhas([]);
    const r = await post('/api/dashboard/escalas', { acao: 'orcamento', itens: campanhas.map((c) => ({ id: c.id, novo: novoOrc(c) })) });
    const j = await r.json().catch(() => ({}));
    setOcupado(false);
    if (!r.ok && !j.resultados) { aviso('erro', 'Não consegui mudar o orçamento', j.error); return; }
    for (const x of (j.resultados || []) as { id: string; ok: boolean; erro?: string; antes?: number; depois?: number; nome?: string; escalaId?: number }[]) {
      marcar({ chave: x.id, estado: x.ok ? 'ok' : 'erro', escalaId: x.escalaId, texto: x.ok ? `${x.nome}: ${brl(x.antes || 0)} → ${brl(x.depois || 0)}` : `${campanhas.find((c) => c.id === x.id)?.name || x.id}: ${x.erro}` });
    }
    if (j.ok) { aviso('ok', 'Orçamento alterado no Google Ads'); onFeito(); }
  }

  async function criarCopias() {
    setOcupado(true); feitas.current = []; setLinhas([]);
    // Cada item = uma cópia (campanha × conta de destino × nº da cópia). Duas ao mesmo tempo.
    type It = { c: CampEscala; dest: Conta | null; n: number };
    const itens: It[] = campanhas.flatMap((c): It[] => modo === 'duplicar'
      ? Array.from({ length: copias }, (_, n): It => ({ c, dest: null, n: n + 1 }))
      : alvos.map((dest): It => ({ c, dest, n: 1 })));
    const criadasPor = new Map<string, { customerId: string; campaignId: string; nome: string; conta: string }[]>();
    let proximo = 0;
    const trabalhar = async () => {
      while (proximo < itens.length) {
        const it = itens[proximo++];
        const chave = `${it.c.id}@${it.dest?.customerId || 'aqui'}#${it.n}`;
        marcar({ chave, estado: 'andando', texto: `${it.c.name} → ${it.dest?.label || 'mesma conta'}…` });
        const [custOrigem] = it.c.id.split(':');
        const nome = `${it.c.name} | ${modo === 'duplicar' ? `ESC${it.n}` : 'LAT'}${mercado ? `-${mercado}` : ''}`.slice(0, 120);
        try {
          const r = await post('/api/products/duplicar-campanha', {
            product: it.c.product_id, customer_id: custOrigem, campaign_id: it.c.id.split(':')[1], para_customer_id: it.dest?.customerId || custOrigem,
            nome, ativar, sem_aviso: true, ...(mercado ? { mercado, traduzir } : {}), ...(urlFinal.trim() ? { url_final: urlFinal.trim() } : {}), criar_tag: criarTag && !(it.dest ? it.dest.temTag : (contas.find((k) => k.customerId === custOrigem)?.temTag ?? true)), ...(orcNum != null ? { orcamento: String(orcNum) } : {}),
          });
          const j = await r.json().catch(() => ({}));
          if (!r.ok || j.error) throw new Error(j.error || `Erro ${r.status}`);
          const lista = criadasPor.get(it.c.id) || [];
          lista.push({ customerId: it.dest?.customerId || custOrigem, campaignId: String(j.campaignId), nome, conta: j.conta || it.dest?.label || it.c.account_name });
          criadasPor.set(it.c.id, lista);
          marcar({ chave, estado: 'ok', texto: `${it.c.name} → ${j.conta || it.dest?.label || 'mesma conta'}: criada ${ativar ? 'ATIVA' : 'pausada'} (${j.resumo || 'ok'})${j.tag?.criada ? ' · tag nativa (META COMPRA) criada' : ''}${j.conferencia && !j.conferencia.identica ? ' · confira: há diferenças' : ''}` });
        } catch (e) {
          marcar({ chave, estado: 'erro', texto: `${it.c.name} → ${it.dest?.label || 'mesma conta'}: ${e instanceof Error ? e.message : String(e)}` });
        }
      }
    };
    await Promise.all([trabalhar(), trabalhar()]);
    // Um registro (e um aviso no grupo) por campanha de origem.
    for (const c of campanhas) {
      const criadas = criadasPor.get(c.id);
      if (criadas?.length) await post('/api/dashboard/escalas', { acao: 'registrar', tipo: modo, origem: { id: c.id, nome: c.name, produto: c.product_id }, criadas, orcamentoCopia: orcNum, ativar }).catch(() => {});
    }
    setOcupado(false);
    if (criadasPor.size) { aviso('ok', ativar ? 'Cópias criadas e ativas' : 'Cópias criadas (pausadas)', ativar ? 'O Google ainda vai aprovar os anúncios.' : 'Revise e ative quando quiser.'); onFeito(); }
  }

  // Janela quente do Radar, em hora de Brasília: sugere subir 1 h ANTES dela (o Google leva um tempo para gastar o orçamento novo).
  useEffect(() => {
    const prod = campanhas.find((c) => c.product_id)?.product_id;
    if (!prod) return;
    type P = { tz: string; mercado: string; confianca: string; quentes: number[]; blocos: { ini: number; fim: number }[] };
    fetchAuthJson<{ produtos: P[] }>(`/api/dashboard/escala-horario?product_id=${encodeURIComponent(prod)}&days=30`).then((r) => {
      const p = r.produtos?.[0];
      if (!p || !p.quentes?.length || !['média', 'alta'].includes(p.confianca)) return;
      const hora = (tz: string) => Number(new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', hourCycle: 'h23' }).format(new Date())) % 24;
      const diff = (((hora(p.tz) - hora('America/Sao_Paulo')) % 24) + 24) % 24;
      const brt = (h: number) => (((h - diff) % 24) + 24) % 24;
      const b = p.blocos[p.quentes[0]];
      const ini = (brt(b.ini) + 23) % 24, fim = brt(b.fim % 24);
      setSugestao({ ini, fim, texto: `Janela quente do Radar: ${String(b.ini).padStart(2, '0')}h–${String(b.fim % 24).padStart(2, '0')}h ${p.mercado} = ${String(brt(b.ini)).padStart(2, '0')}h–${String(fim).padStart(2, '0')}h Brasília. Sugestão: subir 1 h antes (${String(ini).padStart(2, '0')}h) até ${String(fim).padStart(2, '0')}h.` });
    }).catch(() => {});
    fetchAuthJson<{ regras: typeof regras }>(`/api/dashboard/agenda?campanhas=${encodeURIComponent(campanhas.map((c) => c.id).join(','))}`).then((d) => setRegras(d.regras || {})).catch(() => {});
  }, [campanhas]);

  async function salvarAgenda() {
    setOcupado(true); feitas.current = []; setLinhas([]);
    const r = await post('/api/dashboard/agenda', { acao: 'salvar', itens: campanhas.map((c) => ({ id: c.id, pct: pctAg, horaIni, horaFim, dias: [...diasAg] })) });
    const j = await r.json().catch(() => ({}));
    setOcupado(false);
    if (!r.ok && !j.resultados) { aviso('erro', 'Não consegui salvar a agenda', j.error); return; }
    const hh = (n: number) => String(n).padStart(2, '0') + 'h';
    for (const x of (j.resultados || []) as { id: string; ok: boolean; erro?: string; base?: number; boost?: number }[]) {
      const nome = campanhas.find((c) => c.id === x.id)?.name || x.id;
      marcar({ chave: x.id, estado: x.ok ? 'ok' : 'erro', texto: x.ok ? `${nome}: ${brl(x.base || 0)} → ${brl(x.boost || 0)} das ${hh(horaIni)} às ${hh(horaFim)} (Brasília); volta a ${brl(x.base || 0)} depois` : `${nome}: ${x.erro}` });
    }
    if (j.ok) {
      aviso('ok', 'Agenda salva', 'O monitor aplica na próxima rodada (até uns 15 minutos).');
      fetchAuthJson<{ regras: typeof regras }>(`/api/dashboard/agenda?campanhas=${encodeURIComponent(campanhas.map((c) => c.id).join(','))}`).then((d) => setRegras(d.regras || {})).catch(() => {});
      onFeito();
    }
  }
  async function mexerRegra(id: number, acao: 'desligar' | 'ligar' | 'remover') {
    const r = await post('/api/dashboard/agenda', { acao, id });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { aviso('erro', 'Não consegui mudar a agenda', j.error); return; }
    aviso('ok', acao === 'ligar' ? 'Agenda ligada' : acao === 'desligar' ? 'Agenda desligada' : 'Agenda removida', j.aviso);
    fetchAuthJson<{ regras: typeof regras }>(`/api/dashboard/agenda?campanhas=${encodeURIComponent(campanhas.map((c) => c.id).join(','))}`).then((d) => setRegras(d.regras || {})).catch(() => {});
  }

  async function desfazer(l: Linha) {
    if (!l.escalaId) return;
    const r = await post('/api/dashboard/escalas', { acao: 'desfazer', id: l.escalaId });
    const j = await r.json().catch(() => ({}));
    if (r.ok) { marcar({ ...l, escalaId: undefined, texto: l.texto + ' · DESFEITO' }); aviso('ok', 'Orçamento voltou ao valor anterior'); onFeito(); } else aviso('erro', 'Não consegui desfazer', j.error);
  }

  // Lê a campanha por dentro (tudo que será copiado) SEM criar nada: a mesma prévia do botão Duplicar. Os avisos dependem da conta de destino.
  async function verCampanha(indice = verCamp) {
    const c = campanhas[indice];
    if (!c?.product_id) return;
    setLendoCorpo(true); setErroCorpo(null);
    const [cust, camp] = c.id.split(':');
    const dest = modo === 'lateralizar' ? alvos[0]?.customerId : cust;
    const r = await post('/api/products/duplicar-campanha', { product: c.product_id, customer_id: cust, campaign_id: camp, para_customer_id: dest || cust, nome: 'Previa da campanha', previa: true,
      ...(mercado ? { mercado, traduzir } : {}), ...(urlFinal.trim() ? { url_final: urlFinal.trim() } : {}) });
    const j = await r.json().catch(() => ({}));
    setLendoCorpo(false);
    if (!r.ok) { setErroCorpo(j.error || 'Não consegui ler a campanha.'); setCorpo(null); return; }
    setCorpo({ corpo: j.corpo, avisos: j.avisos || [] });
  }
  const semTagN = modo === 'lateralizar' ? alvos.filter((k) => !k.temTag).length : (contas.find((k) => k.customerId === campanhas[0]?.id.split(':')[0])?.temTag === false ? 1 : 0);
  const estado = ativar ? 'ATIVAS' : 'PAUSADAS';
  const linhaMercado = mercadoSel ? [`Muda o país para ${mercadoSel.rotulo} e o idioma para ${mercadoSel.idiomaNome}${traduzir ? ', e traduz os textos dos anúncios com a IA' : ' (os textos ficam como estão)'}.`] : [];

  // "O QUE VAI ACONTECER": frases simples do que será feito (e do que NÃO muda), antes de qualquer clique de confirmação.
  const noVermelho = campanhas.filter((c) => c.veredito === 'cortar');
  const hh2 = (n: number) => String(n).padStart(2, '0') + 'h';
  const oQueVai: string[] = modo === 'agenda'
    ? [`Todo dia, das ${hh2(horaIni)} às ${hh2(horaFim)} (hora de Brasília)${diasAg.size ? ` nos dias escolhidos` : ''}, o orçamento de ${campanhas.length} campanha(s) sobe ${pctAg === 100 ? '100% (dobra)' : `${pctAg}%`}: ${campanhas.slice(0, 3).map((c) => `${brl(c.daily_budget)} → ${brl(c.daily_budget * (1 + pctAg / 100))}`).join(' · ')}${campanhas.length > 3 ? ' …' : ''}.`,
       'Fora da janela volta ao valor normal. O painel (monitor) faz isso sozinho, a cada rodada de uns 15 minutos; nada muda agora no Google.', 'Só o orçamento muda: lance, anúncios e público ficam como estão. Cada mudança manda um aviso no grupo.']
    : modo === 'orcamento'
    ? [`Muda o orçamento diário de ${campanhas.length} campanha(s) direto no Google Ads, agora: ${campanhas.slice(0, 3).map((c) => `${brl(c.daily_budget)} → ${brl(novoOrc(c))}`).join(' · ')}${campanhas.length > 3 ? ' …' : ''}.`,
       'Não muda lance, anúncios, público nem status: só o valor por dia.', 'Fica registrado, com botão de desfazer, e o painel acompanha o resultado em 24 h e 3 dias.']
    : modo === 'duplicar'
      ? [`Cria ${total} campanha(s) NOVA(S) na mesma conta${campanhas.length === 1 ? '' : ' de cada original'}: ${copias} cópia(s) de cada uma, ${mercadoSel ? 'adaptadas ao outro mercado' : 'iguais à original'} (anúncios, públicos, UTM).`, ...linhaMercado,
         `Todas nascem ${estado}${orcNum != null ? `, com ${brl(orcNum)}/dia cada` : ', com o mesmo orçamento da original'}. A original não muda.`, ativar ? 'Vão gastar assim que o Google aprovar os anúncios.' : 'Nada gasta até você ativar.']
      : [`Cria ${campanhas.length * alvos.length} campanha(s) NOVA(S): uma cópia de cada original em cada conta escolhida (${alvos.length} conta(s)).`, ...linhaMercado,
         `Todas nascem ${estado}${orcNum != null ? `, com ${brl(orcNum)}/dia cada` : ', com o mesmo orçamento da original'}. As originais não mudam.`, `${criarTag && semTagN ? `Cria a tag nativa (META COMPRA) em ${semTagN} conta(s) que ainda não têm. ` : ''}${ativar ? 'Vão gastar assim que o Google aprovar os anúncios.' : 'Nada gasta até você ativar.'}`];

  const executar = () => { if (!pronto) return; if (!confirmando) { setConfirmando(true); return; } setConfirmando(false); void (modo === 'orcamento' ? aplicarOrcamento() : modo === 'agenda' ? salvarAgenda() : criarCopias()); };
  const tile = (m: Modo, titulo: string, sub: string) => (
    <button type="button" disabled={ocupado} onClick={() => { setModo(m); setConfirmando(false); setLinhas([]); feitas.current = []; }} className={`flex-1 text-left rounded-lg border px-3 py-2 cursor-pointer ${modo === m ? 'border-[#E4E6EB] bg-[#E4E6EB]/10' : 'border-white/10 hover:border-white/25'}`}>
      <span className={`block text-[12px] font-semibold ${modo === m ? 'text-[#E4E6EB]' : 'text-zinc-200'}`}>{titulo}</span><span className="block text-[10px] text-zinc-500">{sub}</span>
    </button>
  );

  return (
    <>
      <div className="fixed inset-0 bg-black/60 z-40" onClick={() => !ocupado && onFechar()} />
      <div className="fixed z-50 left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-[min(560px,94vw)] max-h-[90vh] overflow-y-auto rounded-xl border border-white/10 bg-[#161D31] shadow-2xl">
        <div className="flex items-center px-5 py-3.5 border-b border-white/8">
          <h3 className="text-sm font-semibold text-zinc-100 flex-1">Escalar {campanhas.length} campanha(s)</h3>
          <button onClick={onFechar} disabled={ocupado} className="text-zinc-400 hover:text-white cursor-pointer"><X className="w-4 h-4" /></button>
        </div>
        <div className="p-5 space-y-4">
          <div className="flex gap-2">{tile('orcamento', 'Subir orçamento', '+20% · +50% · dobrar')}{tile('duplicar', 'Duplicar aqui', 'cópias na mesma conta')}{tile('lateralizar', 'Lateralizar', 'em outras contas')}{tile('agenda', 'Agendar', 'por horário')}</div>

          {modo === 'orcamento' && (
            <div className="space-y-3">
              <div className="flex flex-wrap gap-2">
                {PASSOS.map((p) => <button key={p.rotulo} disabled={ocupado} onClick={() => { setFator(p.fator); setConfirmando(false); }} className={`px-3 py-1.5 rounded-md text-[12px] cursor-pointer ${fator === p.fator ? 'bg-[#005AE3] text-[#06241a] font-semibold' : 'bg-white/8 text-zinc-200'}`}>{p.rotulo}</button>)}
              </div>
              <ul className="space-y-1 max-h-48 overflow-y-auto">
                {campanhas.map((c) => (
                  <li key={c.id} className="text-[12px] flex items-baseline gap-2">
                    <span className="truncate flex-1 text-zinc-300">{c.name}</span>
                    <span className="tabular-nums text-zinc-100 whitespace-nowrap">{brl(c.daily_budget)} → <b>{brl(novoOrc(c))}</b></span>
                    {recentes[c.id] && <span className="text-[10px] text-amber-300 whitespace-nowrap" title={`${recentes[c.id].tipo} por ${recentes[c.id].usuario}`}>escalada há {horas(recentes[c.id].quando)}h</span>}
                  </li>
                ))}
              </ul>
              {forte && <p className="text-[11px] text-amber-300">Mais de 20% de uma vez costuma reiniciar o aprendizado do Google: o CPA pode subir por alguns dias. O painel acompanha e avisa no grupo em 24 h e 3 dias.</p>}
            </div>
          )}

          {modo === 'agenda' && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-2 text-[12px] text-zinc-400">Subir
                {[20, 50, 100].map((p) => <button key={p} disabled={ocupado} onClick={() => { setPctAg(p); setConfirmando(false); }} className={`px-3 py-1.5 rounded-md cursor-pointer ${pctAg === p ? 'bg-[#005AE3] text-[#06241a] font-semibold' : 'bg-white/8 text-zinc-200'}`}>{p === 100 ? 'Dobrar (×2)' : `+${p}%`}</button>)}
              </div>
              <div className="flex flex-wrap items-center gap-2 text-[12px] text-zinc-400">Das
                <select value={horaIni} onChange={(e) => { setHoraIni(Number(e.target.value)); setConfirmando(false); }} className="bg-white/5 border border-white/10 rounded-md px-2 py-1 text-zinc-100 [color-scheme:dark]">{Array.from({ length: 24 }, (_, h) => <option key={h} value={h} className="bg-[#283046]">{hh2(h)}</option>)}</select>
                às
                <select value={horaFim} onChange={(e) => { setHoraFim(Number(e.target.value)); setConfirmando(false); }} className="bg-white/5 border border-white/10 rounded-md px-2 py-1 text-zinc-100 [color-scheme:dark]">{Array.from({ length: 24 }, (_, h) => <option key={h} value={h} className="bg-[#283046]">{hh2(h)}</option>)}</select>
                <span className="text-zinc-500">(hora de Brasília)</span>
              </div>
              {sugestao && (
                <p className="text-[11px] text-[#E4E6EB] flex flex-wrap items-center gap-2">{sugestao.texto}
                  <button type="button" onClick={() => { setHoraIni(sugestao.ini); setHoraFim(sugestao.fim); setConfirmando(false); }} className="px-2 py-0.5 rounded-md bg-[#E4E6EB]/15 hover:bg-[#E4E6EB]/25 cursor-pointer">usar</button>
                </p>
              )}
              <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-zinc-400">Dias:
                <button type="button" onClick={() => { setDiasAg(new Set()); setConfirmando(false); }} className={`px-2 py-1 rounded-md cursor-pointer ${diasAg.size === 0 ? 'bg-[#E4E6EB]/15 text-[#E4E6EB]' : 'bg-white/5'}`}>todos</button>
                {([['Seg', 1], ['Ter', 2], ['Qua', 3], ['Qui', 4], ['Sex', 5], ['Sáb', 6], ['Dom', 0]] as const).map(([n, d]) => (
                  <button key={d} type="button" onClick={() => { setDiasAg((s) => { const x = new Set(s); x.has(d) ? x.delete(d) : x.add(d); return x; }); setConfirmando(false); }} className={`px-2 py-1 rounded-md cursor-pointer ${diasAg.has(d) ? 'bg-[#E4E6EB]/15 text-[#E4E6EB]' : 'bg-white/5'}`}>{n}</button>
                ))}
              </div>
              {campanhas.some((c) => regras[c.id]) && (
                <ul className="space-y-1 rounded-lg border border-white/10 bg-[#1E263B] px-3 py-2">
                  <li className="text-[11px] text-zinc-500">Já têm agenda (salvar de novo substitui):</li>
                  {campanhas.filter((c) => regras[c.id]).map((c) => { const g = regras[c.id]; return (
                    <li key={c.id} className="text-[11px] flex items-center gap-2 text-zinc-300">
                      <span className="truncate flex-1">{c.name}</span>
                      <span className="whitespace-nowrap">{hh2(g.hora_ini)}–{hh2(g.hora_fim)} · {brl(g.base)} → {brl(g.boost)}{g.estado === 'subido' ? ' (subido agora)' : ''}</span>
                      {g.ativo ? <button onClick={() => mexerRegra(g.id, 'desligar')} className="text-amber-300 cursor-pointer">desligar</button> : <><button onClick={() => mexerRegra(g.id, 'ligar')} className="text-[#28C76F] cursor-pointer">ligar</button><button onClick={() => mexerRegra(g.id, 'remover')} className="text-red-300 cursor-pointer">remover</button></>}
                    </li>
                  ); })}
                </ul>
              )}
              <p className="text-[11px] text-zinc-500">Sobe e desce todo dia nas mesmas horas, e o Google pode levar alguns dias para se ajustar. Só funciona com orçamento próprio da campanha (não compartilhado).</p>
            </div>
          )}

          {modo === 'duplicar' && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-2 text-[12px] text-zinc-400">Cópias de cada campanha:
                {[1, 2, 3, 5].map((n) => <button key={n} disabled={ocupado} onClick={() => { setCopias(n); setConfirmando(false); }} className={`px-3 py-1 rounded-md cursor-pointer ${copias === n ? 'bg-[#005AE3] text-[#06241a] font-semibold' : 'bg-white/8 text-zinc-200'}`}>{n}</button>)}
              </div>
              <label className="block text-[11px] text-zinc-500">Orçamento por dia de cada cópia (em branco = igual à original)
                <input value={orcCopia} onChange={(e) => setOrcCopia(e.target.value)} className={`mt-1 w-full bg-white/5 border rounded-md px-2 py-1.5 text-[12px] text-zinc-100 ${orcInvalido ? 'border-red-500/60' : 'border-white/10'}`} />
              </label>
              <p className="text-[11px] text-zinc-500">As cópias disputam o mesmo leilão e o mesmo público da original, então uma pode tirar verba da outra. Todas nascem pausadas.</p>
            </div>
          )}

          {modo === 'lateralizar' && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-2 text-[12px] text-zinc-400">Escolher as primeiras
                <input value={qtd} onChange={(e) => setQtd(e.target.value.replace(/\D/g, ''))} inputMode="numeric" className="w-12 bg-white/5 border border-white/10 rounded-md px-2 py-1 text-center text-zinc-100" aria-label="Quantidade de contas" /> contas
                <button type="button" onClick={() => { setDestSel(new Set(contas.slice(0, Math.min(30, Number(qtd) || 0)).map((k) => k.customerId))); setConfirmando(false); }} className="px-2 py-1 rounded-md bg-white/8 text-zinc-200 cursor-pointer">aplicar</button>
                <button type="button" onClick={() => setDestSel(new Set())} className="text-zinc-500 hover:text-zinc-300 cursor-pointer">limpar</button>
              </div>
              <div className="max-h-40 overflow-y-auto rounded-lg border border-white/10 divide-y divide-white/5">
                {contas.map((k) => (
                  <label key={k.customerId} className="flex items-center gap-2 px-2.5 py-1.5 text-[12px] text-zinc-200 cursor-pointer hover:bg-white/[0.03]">
                    <input type="checkbox" checked={destSel.has(k.customerId)} onChange={() => { setDestSel((s) => { const n = new Set(s); n.has(k.customerId) ? n.delete(k.customerId) : n.add(k.customerId); return n; }); setConfirmando(false); }} className="accent-[#005AE3]" />
                    <span className="truncate flex-1">{k.label}</span>{!k.temTag && <span className="text-[10px] text-amber-300">sem tag nativa</span>}
                  </label>
                ))}
                {contas.length === 0 && <p className="px-3 py-2 text-[11px] text-zinc-500">Carregando as contas…</p>}
              </div>
              <label className="block text-[11px] text-zinc-500">Orçamento por dia de cada cópia (em branco = igual à original)
                <input value={orcCopia} onChange={(e) => setOrcCopia(e.target.value)} className={`mt-1 w-full bg-white/5 border rounded-md px-2 py-1.5 text-[12px] text-zinc-100 ${orcInvalido ? 'border-red-500/60' : 'border-white/10'}`} />
              </label>
              <p className="text-[11px] text-zinc-500">{campanhas.length} campanha(s) × {alvos.length} conta(s) = {campanhas.length * alvos.length} cópia(s) pausadas. A tag nativa (META COMPRA) é criada nas contas que não têm.</p>
            </div>
          )}

          {(modo === 'duplicar' || modo === 'lateralizar') && semProduto.length > 0 && <p className="text-[11px] text-amber-300">{semProduto.length} campanha(s) sem produto: ligue a um produto antes de duplicar.</p>}

          {(modo === 'duplicar' || modo === 'lateralizar') && (
            <div className="space-y-3">
              {/* Outro mercado (opcional): clonar a campanha para outro país e idioma */}
              <div className="rounded-lg border border-white/10 p-3 space-y-2">
                <label className="block text-[11px] text-zinc-500">Mercado da cópia <span className="text-zinc-600">(opcional — só Demand Gen)</span>
                  <select value={mercado} disabled={ocupado} onChange={(e) => { setMercado(e.target.value); setCorpo(null); setConfirmando(false); }} className="mt-1 w-full bg-white/5 border border-white/10 rounded-md px-2 py-1.5 text-[12px] text-zinc-100 [color-scheme:dark]">
                    <option value="" className="bg-[#283046]">Igual à original (mesmo país e idioma)</option>
                    {MERCADOS.map((k) => <option key={k.codigo} value={k.codigo} className="bg-[#283046]">{k.bandeira} {k.rotulo} — {k.idiomaNome}</option>)}
                  </select>
                </label>
                {mercadoSel && (
                  <>
                    <label className="flex items-start gap-2 text-[11px] text-zinc-300 cursor-pointer">
                      <input type="checkbox" checked={traduzir} disabled={ocupado} onChange={(e) => { setTraduzir(e.target.checked); setCorpo(null); setConfirmando(false); }} className="accent-[#005AE3] mt-0.5" />
                      <span>Traduzir os textos dos anúncios para {mercadoSel.idiomaNome} (IA). <span className="text-zinc-500">Mantém o sentido e respeita os limites do Google; leia antes de ativar.</span></span>
                    </label>
                    <label className="block text-[11px] text-zinc-500">Página de destino deste mercado <span className="text-zinc-600">(deixe em branco para manter a da original)</span>
                      <input value={urlFinal} onChange={(e) => { setUrlFinal(e.target.value); setCorpo(null); }} placeholder="https://…" className="mt-1 w-full bg-white/5 border border-white/10 rounded-md px-2 py-1.5 text-[12px] text-zinc-100" />
                    </label>
                    <p className="text-[11px] text-amber-300">Troca o país e o idioma da campanha. A moeda segue a da conta de destino. Os vídeos e imagens continuam os mesmos: se forem falados em português, troque os vídeos antes de ativar.</p>
                  </>
                )}
              </div>

              {/* A campanha por dentro: tudo que será copiado (a mesma prévia do botão Duplicar) */}
              <div className="space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <button type="button" disabled={semProduto.length === campanhas.length || (lendoCorpo && !corpo)} onClick={() => { const abrir = !mostrarCorpo; setMostrarCorpo(abrir); if (abrir && !corpo) void verCampanha(); }}
                    className="text-xs px-3 py-1.5 rounded-lg border border-white/15 text-zinc-200 hover:text-white cursor-pointer disabled:opacity-40">
                    {lendoCorpo && !corpo ? 'Lendo a campanha…' : mostrarCorpo ? 'Esconder a campanha por dentro' : 'Ver a campanha por dentro (tudo que será copiado)'}
                  </button>
                  {mostrarCorpo && campanhas.length > 1 && (
                    <select value={verCamp} onChange={(e) => { const i = Number(e.target.value); setVerCamp(i); setCorpo(null); void verCampanha(i); }} className="bg-white/5 border border-white/10 rounded-md px-2 py-1 text-[11px] text-zinc-200 [color-scheme:dark] max-w-[260px]">
                      {campanhas.map((c, i) => <option key={c.id} value={i} className="bg-[#283046]">{c.name.slice(0, 50)}</option>)}
                    </select>
                  )}
                </div>
                {erroCorpo && <p className="text-[11px] text-red-400">{erroCorpo}</p>}
                {mostrarCorpo && corpo && (
                  <div className="rounded-lg border border-white/10 bg-[#1E263B] max-h-72 overflow-y-auto divide-y divide-white/5">
                    {corpo.avisos.length > 0 && <div className="p-3 text-[11px] text-amber-300 space-y-0.5"><p className="font-semibold">O que NÃO vai junto:</p>{corpo.avisos.map((a) => <p key={a}>• {a}</p>)}</div>}
                    {corpo.corpo.secoes.filter((sec) => sec.linhas.length > 0).map((sec) => (
                      <details key={sec.titulo} open={/^(Campanha|Local|Grupo de an)/.test(sec.titulo)}>
                        <summary className="px-3 py-2 text-xs font-medium text-zinc-200 cursor-pointer select-none hover:bg-white/[0.03]">{sec.titulo} <span className="text-zinc-500">({sec.linhas.length})</span></summary>
                        <ul className="px-3 pb-2.5 space-y-0.5">{sec.linhas.map((l, i) => <li key={i} className="text-[11px] text-zinc-400 break-words">{l}</li>)}</ul>
                      </details>
                    ))}
                  </div>
                )}
              </div>

              {/* tag nativa (META COMPRA): sem ela a conta nova não devolve as vendas ao Google e a campanha não otimiza */}
              <label className={`flex items-start gap-2 text-[11px] cursor-pointer rounded-lg border p-2.5 ${semTagN ? 'border-amber-400/30 bg-amber-500/5 text-zinc-300' : 'border-white/10 text-zinc-400'}`}>
                <input type="checkbox" checked={criarTag} disabled={ocupado} onChange={(e) => { setCriarTag(e.target.checked); setConfirmando(false); }} className="accent-[#005AE3] mt-0.5" />
                <span className="space-y-1 block">
                  <b className="block">Criar a tag nativa (META COMPRA) nas contas que ainda não têm.{semTagN ? ` (${semTagN} conta(s) sem a tag nativa)` : ' (todas as contas escolhidas já têm)'}</b>
                  <span className="block">Cria/reaproveita a tag nativa "PFxxx - AUTO" + a meta META COMPRA só com ela; as campanhas ativas da conta passam a usar essa meta e as metas padrão de compra são desmarcadas.</span>
                  <span className="block text-zinc-500">Cria só a ação de conversão da conta. O script do site e o webhook do pagamento são do produto e não mudam.</span>
                </span>
              </label>

              {/* Ativar ou deixar pausada */}
              <label className="flex items-start gap-2 text-xs text-zinc-300 cursor-pointer">
                <input type="checkbox" checked={ativar} disabled={ocupado} onChange={(e) => { setAtivar(e.target.checked); setConfirmando(false); }} className="accent-[#005AE3] mt-0.5" />
                <span>Ativar ao criar <span className="text-zinc-500">(padrão: nasce pausada para você revisar antes)</span>
                  {ativar && <span className="block text-[11px] text-amber-300">As cópias vão gastar assim que o Google aprovar os anúncios (minutos a horas).</span>}
                </span>
              </label>
            </div>
          )}

          {noVermelho.length > 0 && (
            <p className="text-[12px] text-red-300 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2">
              Atenção: {noVermelho.length === 1 ? `"${noVermelho[0].name}" está no vermelho${noVermelho[0].roas != null ? ` (ROAS ${noVermelho[0].roas.toFixed(2).replace('.', ',')}x)` : ''}` : `${noVermelho.length} das campanhas estão no vermelho`}. Escalar uma campanha que perde dinheiro aumenta o prejuízo.
            </p>
          )}

          <div className="rounded-lg border border-white/10 bg-[#1E263B] px-3 py-2.5 space-y-1">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-zinc-500">O que vai acontecer</p>
            {oQueVai.map((l, i) => <p key={i} className="text-[12px] text-zinc-300 leading-snug">• {l}</p>)}
          </div>

          {linhas.length > 0 && (
            <ul className="space-y-1 max-h-48 overflow-y-auto border-t border-white/8 pt-3">
              {linhas.map((l) => (
                <li key={l.chave} className={`text-[11px] flex items-start gap-1.5 ${l.estado === 'erro' ? 'text-red-400' : l.estado === 'ok' ? 'text-[#4ade80]' : 'text-zinc-400'}`}>
                  {l.estado === 'andando' ? <Loader2 className="w-3 h-3 mt-0.5 shrink-0 animate-spin" /> : l.estado === 'ok' ? <CheckCircle2 className="w-3 h-3 mt-0.5 shrink-0" /> : <XCircle className="w-3 h-3 mt-0.5 shrink-0" />}
                  <span className="flex-1 min-w-0 break-words">{l.texto}</span>
                  {l.escalaId && !ocupado && <button onClick={() => desfazer(l)} className="text-amber-300 hover:text-amber-200 cursor-pointer whitespace-nowrap">desfazer</button>}
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="px-5 py-3.5 border-t border-white/8 space-y-2">
          {confirmando && <p className="text-[11px] text-zinc-300">{modo === 'agenda' ? `Vai salvar a agenda de ${campanhas.length} campanha(s): sobe ${pctAg}% das ${hh2(horaIni)} às ${hh2(horaFim)} todo dia e volta ao normal depois. Nada muda no Google até a janela começar.` : modo === 'orcamento' ? `Vai mudar o orçamento de ${campanhas.length} campanha(s) no Google Ads agora${forte ? ' (aumento forte)' : ''}. Sai um aviso no grupo.` : `Vai criar ${modo === 'duplicar' ? total : campanhas.length * alvos.length} cópia(s), todas ${ativar ? 'ATIVAS na hora' : 'pausadas'}${criarTag && semTagN ? ` e a tag nativa (META COMPRA) em ${semTagN} conta(s)` : ''}. Sai um resumo no grupo.`}</p>}
          <button onClick={executar} disabled={!pronto} className={`w-full py-2.5 rounded-lg text-sm font-semibold cursor-pointer disabled:opacity-40 ${confirmando ? 'bg-amber-400 text-[#161D31]' : 'bg-[#005AE3] text-white'}`}>
            {ocupado ? 'Executando…' : confirmando ? 'Confirmar' : modo === 'agenda' ? 'Salvar agenda' : modo === 'orcamento' ? `Aplicar ${PASSOS.find((p) => p.fator === fator)?.rotulo}` : modo === 'duplicar' ? `Criar ${total} cópia(s)` : alvos.length ? `Criar ${campanhas.length * alvos.length} cópia(s) em ${alvos.length} conta(s)` : 'Escolha as contas'}
          </button>
          {confirmando && <button onClick={() => setConfirmando(false)} className="w-full text-xs text-zinc-400 hover:text-white cursor-pointer">cancelar</button>}
        </div>
      </div>
    </>
  );
}
