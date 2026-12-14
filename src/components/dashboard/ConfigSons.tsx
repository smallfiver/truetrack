'use client';

import { useEffect, useRef, useState } from 'react';
import { Play, Volume2, Upload, Trash2 } from 'lucide-react';
import { SONS, TIPOS_SOM, carregarPrefs, liberarAudioNoPrimeiroClique, prefsPadrao, removerSomCustom, salvarPrefs, salvarSomCustom, tocar, type PrefsSom, type SomId } from '@/lib/sons';

// Painel "Sons de notificação": liga/desliga, volume, som de cada tipo de aviso, horário de silêncio e som próprio.
export function ConfigSons() {
  const [p, setP] = useState<PrefsSom>(prefsPadrao);
  const [pronto, setPronto] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const arq = useRef<HTMLInputElement>(null);

  useEffect(() => { setP(carregarPrefs()); setPronto(true); liberarAudioNoPrimeiroClique(); }, []);
  const mudar = (novo: PrefsSom) => { setP(novo); salvarPrefs(novo); };
  // Teste com retorno na tela: mostra o estado do áudio do navegador, pra saber se o problema é o painel ou o som do aparelho.
  const testar = async (som: SomId) => {
    if (som === 'nenhum') { setMsg('Este aviso está em "Sem som": escolha um som ao lado.'); return; }
    if (p.volume === 0) { setMsg('O volume está em 0%: aumente o controle de volume acima.'); return; }
    const erro = await tocar(som, p.volume);
    setMsg(erro ? 'Não consegui tocar: ' + erro + '.' : '▶ Tocou. Se não ouviu, confira a saída de áudio do computador e se a aba não está silenciada.');
  };
  const setSom = (tipo: string, som: SomId) => mudar({ ...p, porTipo: { ...p.porTipo, [tipo]: som } });

  const enviar = async (f: File | undefined) => {
    if (!f) return;
    const r = await salvarSomCustom(f);
    if (r.erro) { setMsg(r.erro); return; }
    setMsg(null); mudar({ ...p, customNome: r.nome }); void tocar('custom', p.volume);
  };
  const tirarCustom = () => {
    removerSomCustom();
    const porTipo = Object.fromEntries(Object.entries(p.porTipo).map(([k, v]) => [k, v === 'custom' ? 'nenhum' : v])) as Record<string, SomId>;
    mudar({ ...p, customNome: null, porTipo });
  };

  if (!pronto) return null;
  const caixa = 'rounded-xl bg-[#283046] border border-white/8 p-5 space-y-4';
  const campo = 'bg-[#161D31] border border-white/10 rounded-lg px-2.5 py-1.5 text-xs text-zinc-200';
  return (
    <div className={caixa}>
      <div className="flex items-center gap-3">
        <Volume2 className="w-4 h-4 text-[#E4E6EB]" />
        <div className="flex-1">
          <h2 className="text-sm font-semibold text-zinc-100">Sons de notificação</h2>
          <p className="text-[11px] text-zinc-500">Tocam quando chega aviso novo, com o painel ou o app aberto. Salvo neste navegador/app. O som só é liberado depois do primeiro clique na página.</p>
        </div>
        <button type="button" role="switch" aria-checked={p.ativo} onClick={() => mudar({ ...p, ativo: !p.ativo })}
          className={`w-10 h-6 rounded-full relative cursor-pointer transition-colors ${p.ativo ? 'bg-[#005AE3]' : 'bg-zinc-600'}`}>
          <span className="absolute top-1 w-4 h-4 rounded-full bg-white transition-all" style={{ left: p.ativo ? 22 : 4 }} />
        </button>
      </div>

      {p.ativo && (
        <>
          <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
            <label className="flex items-center gap-2 text-xs text-zinc-300">Volume
              <input type="range" min={0} max={100} value={Math.round(p.volume * 100)} onChange={(e) => mudar({ ...p, volume: Number(e.target.value) / 100 })} className="accent-[#005AE3] w-40" />
              <span className="tabular-nums w-8 text-zinc-400">{Math.round(p.volume * 100)}%</span>
            </label>
            <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-300">
              <label className="flex items-center gap-2 cursor-pointer"><input type="checkbox" checked={p.silenciar.ativo} onChange={(e) => mudar({ ...p, silenciar: { ...p.silenciar, ativo: e.target.checked } })} className="accent-[#005AE3]" /> Silenciar das</label>
              <input type="time" value={p.silenciar.de} disabled={!p.silenciar.ativo} onChange={(e) => mudar({ ...p, silenciar: { ...p.silenciar, de: e.target.value } })} className={campo} />
              <span>às</span>
              <input type="time" value={p.silenciar.ate} disabled={!p.silenciar.ativo} onChange={(e) => mudar({ ...p, silenciar: { ...p.silenciar, ate: e.target.value } })} className={campo} />
            </div>
          </div>

          <div className="divide-y divide-white/5 border border-white/8 rounded-lg">
            {TIPOS_SOM.map((t) => (
              <div key={t.tipo} className="flex items-center gap-3 px-3 py-2">
                <span className="flex-1 text-xs text-zinc-200">{t.rotulo}</span>
                <select value={p.porTipo[t.tipo] ?? t.padrao} onChange={(e) => setSom(t.tipo, e.target.value as SomId)} className={`${campo} cursor-pointer`}>
                  {SONS.filter((s) => s.id !== 'custom' || p.customNome).map((s) => <option key={s.id} value={s.id} className="bg-[#283046]">{s.rotulo}</option>)}
                </select>
                <button type="button" title="Testar" onClick={() => testar(p.porTipo[t.tipo] ?? t.padrao)} className="w-8 h-8 flex items-center justify-center rounded-lg border border-white/10 text-zinc-300 hover:text-[#E4E6EB] hover:border-[#E4E6EB]/40 cursor-pointer">
                  <Play className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <input ref={arq} type="file" accept="audio/*" className="hidden" onChange={(e) => { void enviar(e.target.files?.[0]); e.target.value = ''; }} />
            <button type="button" onClick={() => arq.current?.click()} className="text-xs px-3 py-2 rounded-lg border border-white/15 text-zinc-200 hover:text-white cursor-pointer flex items-center gap-1.5"><Upload className="w-3.5 h-3.5" /> Enviar meu som (até 300 KB)</button>
            {p.customNome && (
              <span className="text-xs text-zinc-400 flex items-center gap-2">
                {p.customNome}
                <button type="button" onClick={tirarCustom} title="Remover" className="text-zinc-500 hover:text-red-400 cursor-pointer"><Trash2 className="w-3.5 h-3.5" /></button>
              </span>
            )}
            <button type="button" onClick={() => mudar(prefsPadrao())} className="text-xs text-zinc-500 hover:text-zinc-200 cursor-pointer ml-auto">Voltar ao padrão</button>
          </div>
          {msg && <p className="text-xs text-amber-300">{msg}</p>}
        </>
      )}
    </div>
  );
}
