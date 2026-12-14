'use client';

import { useState } from 'react';
import { fetchAuth } from '@/lib/auth';

export type Modelo = { conta: string; campanhaId: string; nome: string; orcamento: number };
type Previa = {
  plano_id: number; produto: string;
  campanha: Record<string, unknown>;
  contas: { conta: string; nome_campanha: string; pronta: boolean; problema: string | null; dominio: string | null; tag_nativa: string }[];
  avisos: string[];
};
type Resultado = { conta: string; nome: string; ok: boolean; campaignId?: string; avisouGrupo?: boolean; erro?: string };

const MERCADOS = ['', 'BR', 'PT', 'US', 'GB', 'CA', 'AU', 'IT', 'FR', 'DE', 'ES', 'MX', 'AR', 'CO', 'CL', 'PE'];
const ROTULOS: Record<string, string> = { orcamento_dia: 'Orçamento/dia', lance: 'Lance', nasce: 'Nasce', inicio: 'Início', mercado: 'Mercado', pagina: 'Página', meta: 'Meta', modo: 'Modo', utm: 'UTM' };
const campo = 'mt-0.5 w-full rounded-lg border border-white/10 bg-black/30 px-2.5 py-1.5 text-sm text-zinc-100 outline-none focus:border-sky-400';

async function postar<T>(corpo: Record<string, unknown>): Promise<T> {
  const r = await fetchAuth('/api/subir/subida', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(corpo) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(String(j?.error || `Erro ${r.status}`));
  return j as T;
}

/** Subir pela tela: modelo (escolhido nas campanhas de uma conta) → contas marcadas na tabela → prévia validada → confirmar. */
export function NovaSubida({ modelo, destinos, limpar, fechar }: { modelo: Modelo; destinos: string[]; limpar: () => void; fechar: () => void }) {
  const [nome, setNome] = useState(modelo.nome);
  const [orcamento, setOrcamento] = useState(String(modelo.orcamento || ''));
  const [lance, setLance] = useState<'' | 'MAX' | 'CPA'>('');
  const [cpa, setCpa] = useState('');
  const [ativar, setAtivar] = useState(false);
  const [inicio, setInicio] = useState('');
  const [mercado, setMercado] = useState('');
  const [url, setUrl] = useState('');
  const [previa, setPrevia] = useState<Previa | null>(null);
  const [resultados, setResultados] = useState<Resultado[] | null>(null);
  const [ocupado, setOcupado] = useState<'' | 'preparando' | 'subindo'>('');
  const [erro, setErro] = useState('');

  const preparar = async () => {
    setErro(''); setPrevia(null); setOcupado('preparando');
    try {
      setPrevia(await postar<Previa>({
        acao: 'preparar', modelo_conta: modelo.conta, modelo_campanha_id: modelo.campanhaId, contas: destinos, nome,
        ...(Number(orcamento) > 0 ? { orcamento: Number(orcamento) } : {}), ...(lance ? { lance } : {}),
        ...(lance === 'CPA' ? { cpa: Number(cpa.replace(',', '.')) } : {}), ativar,
        ...(inicio ? { inicio: `${inicio.replace('T', ' ')}:00` } : {}), ...(mercado ? { mercado } : {}), ...(url ? { url_final: url } : {}),
      }));
    } catch (e) { setErro(e instanceof Error ? e.message : 'Não deu para preparar.'); }
    setOcupado('');
  };
  const confirmar = async () => {
    if (!previa) return;
    setErro(''); setOcupado('subindo');
    try {
      const r = await postar<{ resultados: Resultado[] }>({ acao: 'confirmar', plano_id: previa.plano_id });
      setResultados(r.resultados); limpar();
    } catch (e) { setErro(e instanceof Error ? e.message : 'Não deu para subir.'); }
    setOcupado('');
  };
  // Mudou algo depois da prévia: a prévia antiga não vale mais.
  const mudou = <T,>(set: (v: T) => void) => (v: T) => { set(v); setPrevia(null); };
  const prontas = previa?.contas.filter((c) => c.pronta).length || 0;

  return (
    <section aria-label="Nova subida" className="fixed bottom-4 right-4 z-30 max-h-[85vh] w-[440px] overflow-y-auto rounded-2xl border border-white/10 bg-[#1b1b1b] p-5 shadow-2xl">
      <div className="mb-3 flex items-start gap-2">
        <div className="mr-auto">
          <h2 className="font-semibold">Nova subida</h2>
          <p className="text-xs text-zinc-500">Modelo: {modelo.conta}, campanha {modelo.campanhaId}</p>
        </div>
        <button onClick={fechar} aria-label="Fechar" className="rounded-lg px-2 py-1 text-zinc-400 hover:bg-white/10">✕</button>
      </div>

      {resultados ? (
        <div className="space-y-2">
          {resultados.map((r) => (
            <p key={r.conta} className={`rounded-lg p-2 text-sm ${r.ok ? 'bg-emerald-500/10 text-emerald-300' : 'bg-rose-500/10 text-rose-300'}`}>
              {r.ok ? `Subiu em ${r.conta} (id ${r.campaignId})${r.avisouGrupo ? ', grupo avisado' : ''}` : `${r.conta}: ${r.erro}`}
            </p>
          ))}
          <button onClick={fechar} className="w-full rounded-lg bg-white py-2 text-sm font-medium text-black">Fechar</button>
        </div>
      ) : (
        <>
          <p className="mb-3 text-sm">Contas: {destinos.length ? destinos.join(', ') : <span className="text-amber-400">marque as contas na tabela</span>}</p>
          <div className="grid grid-cols-2 gap-2 text-xs text-zinc-400">
            <label className="col-span-2">Nome da campanha<input className={campo} value={nome} onChange={(e) => mudou(setNome)(e.target.value)} /></label>
            <label>Orçamento/dia<input className={campo} inputMode="decimal" value={orcamento} onChange={(e) => mudou(setOrcamento)(e.target.value)} /></label>
            <label>Lance<select className={campo} value={lance} onChange={(e) => mudou(setLance)(e.target.value as '' | 'MAX' | 'CPA')}>
              <option value="">Igual ao modelo</option><option value="MAX">MAX</option><option value="CPA">CPA</option></select></label>
            {lance === 'CPA' && <label>CPA alvo<input className={campo} inputMode="decimal" value={cpa} onChange={(e) => mudou(setCpa)(e.target.value)} /></label>}
            <label>Mercado<select className={campo} value={mercado} onChange={(e) => mudou(setMercado)(e.target.value)}>
              {MERCADOS.map((m) => <option key={m} value={m}>{m || 'Igual ao modelo'}</option>)}</select></label>
            <label>Início (fuso da conta)<input type="datetime-local" className={campo} value={inicio} onChange={(e) => mudou(setInicio)(e.target.value)} /></label>
            <label className="col-span-2">Página nova (opcional)<input className={campo} placeholder="https://…" value={url} onChange={(e) => mudou(setUrl)(e.target.value)} /></label>
          </div>
          <div className="mt-3 flex rounded-lg border border-white/10 p-0.5 text-sm" role="group" aria-label="Nasce">
            <button onClick={() => mudou(setAtivar)(false)} aria-pressed={!ativar} className={`flex-1 rounded-md py-1.5 ${!ativar ? 'bg-white text-black' : 'text-zinc-400'}`}>Pausada</button>
            <button onClick={() => mudou(setAtivar)(true)} aria-pressed={ativar} className={`flex-1 rounded-md py-1.5 ${ativar ? 'bg-emerald-400 text-black' : 'text-zinc-400'}`}>Já ativa</button>
          </div>
          <p className="mt-2 text-xs text-zinc-500">Meta: NATIVE TAG + META COMPRA (criada se faltar). UTM {'{PF}-{VIDEO}-{TIPO}'} em cada anúncio. Aviso completo no grupo.</p>

          {previa && (
            <div className="mt-4 rounded-xl bg-black/30 p-3 text-sm">
              <p className="mb-2 font-medium">Prévia: {previa.produto}</p>
              <dl className="mb-2 grid grid-cols-[110px_1fr] gap-x-2 gap-y-0.5 text-xs">
                {Object.entries(ROTULOS).filter(([k]) => previa.campanha[k] != null).map(([k, r]) => (
                  <div key={k} className="contents"><dt className="text-zinc-500">{r}</dt><dd className="break-all">{String(previa.campanha[k])}</dd></div>
                ))}
              </dl>
              <ul className="space-y-1 text-xs">
                {previa.contas.map((c) => (
                  <li key={c.conta} className={c.pronta ? 'text-emerald-300' : 'text-rose-300'}>
                    {c.pronta ? '✓' : '✕'} {c.conta}: {c.nome_campanha}{c.dominio ? `, ${c.dominio}` : ''}{c.problema ? ` (${c.problema})` : ''}
                  </li>
                ))}
              </ul>
              {previa.avisos.map((a) => <p key={a} className="mt-1 text-xs text-amber-400">{a}</p>)}
            </div>
          )}
          {erro && <p className="mt-3 rounded-lg bg-rose-500/10 p-2 text-sm text-rose-300">{erro}</p>}
          <div className="mt-4 flex gap-2">
            <button onClick={preparar} disabled={!destinos.length || !!ocupado}
              className="flex-1 rounded-lg border border-white/15 py-2 text-sm hover:bg-white/10 disabled:opacity-40">{ocupado === 'preparando' ? 'Conferindo no Google…' : previa ? 'Refazer prévia' : 'Ver prévia'}</button>
            {previa && (
              <button onClick={confirmar} disabled={!prontas || !!ocupado}
                className="flex-1 rounded-lg bg-white py-2 text-sm font-medium text-black disabled:opacity-40">
                {ocupado === 'subindo' ? 'Subindo…' : `Subir ${prontas} campanha${prontas === 1 ? '' : 's'}`}
              </button>
            )}
          </div>
        </>
      )}
    </section>
  );
}
