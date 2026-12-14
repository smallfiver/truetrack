'use client';

import { useEffect, useState } from 'react';
import { Copy } from 'lucide-react';
import { fetchAuthJson } from '@/lib/auth';
import { post } from '@/lib/ui';
import { btnAzul } from './Abas';

// "Gerar script TrueTrack": UMA tag (<script src=".../t.js?k=...">). Ela carrega o GTM + GA4 do produto por baixo
// e o domínio da página entra sozinho no produto. Sem GTM ainda, pede ao pai para gerar (o mesmo "Gerar script" de antes).
type Estado = { chave: string | null; tag: string | null; dominios: string[] };
type Decisao = { hostname: string; acao: 'cadastrado' | 'ja_tinha' | 'ignorado'; motivo?: string; pessoas: number };

export function ScriptTrueTrack({ produto, temGtm, onGerarGtm, onCopiar }: { produto: string; temGtm: boolean; onGerarGtm: () => void; onCopiar: (t: string) => void }) {
  const [e, setE] = useState<Estado | null>(null);
  const [decisoes, setDecisoes] = useState<Decisao[]>([]);
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [copiou, setCopiou] = useState(false);

  const carregar = () => fetchAuthJson<Estado>(`/api/products/script-truetrack?product_id=${encodeURIComponent(produto)}`).then(setE).catch((x) => setErro(String(x?.message || x)));
  useEffect(() => { carregar(); // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [produto]);

  // Com a tag já gerada, cada abertura confere onde ela rodou e cadastra os domínios novos.
  useEffect(() => {
    if (!e?.chave) return;
    post('/api/products/script-truetrack', { product: produto, acao: 'sincronizar' })
      .then((r) => r.json())
      .then((j) => {
        const lista: Decisao[] = j?.decisoes || [];
        setDecisoes(lista);
        if (lista.some((d) => d.acao === 'cadastrado')) carregar();
      })
      .catch(() => { /* conferência é extra: a tag funciona sem ela */ });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [e?.chave, produto]);

  const gerar = async () => {
    setOcupado(true); setErro(null);
    try {
      const r = await post('/api/products/script-truetrack', { product: produto, acao: 'gerar' });
      const j = await r.json();
      if (!r.ok) throw new Error(j?.error || 'Não consegui gerar.');
      setE((atual) => ({ chave: j.chave, tag: j.tag, dominios: atual?.dominios || [] }));
      if (!temGtm) onGerarGtm(); // GTM + GA4 dedicados: o Worker passa a carregá-los pela tag assim que existirem
    } catch (x) { setErro(String((x as Error).message || x)); }
    setOcupado(false);
  };

  if (erro) return <p className="text-sm text-red-400">{erro}</p>;
  if (!e) return <p className="text-xs text-zinc-400">Lendo o script…</p>;

  if (!e.tag) {
    return (
      <div className="rounded-lg border border-[#005AE3]/30 bg-[#005AE3]/5 p-3 space-y-2">
        <p className="text-xs text-zinc-200">Uma tag só, do TrueTrack. Ela carrega o Google Tag Manager e o GA4 deste produto por baixo, grava visita, clique no checkout e carimba o link com a origem. O domínio da página entra sozinho: não precisa cadastrar.</p>
        <button onClick={gerar} disabled={ocupado} className={`${btnAzul} !py-2 disabled:opacity-50`}>{ocupado ? 'Gerando…' : 'Gerar script TrueTrack'}</button>
      </div>
    );
  }

  const cadastrados = decisoes.filter((d) => d.acao === 'cadastrado');
  const ignorados = decisoes.filter((d) => d.acao === 'ignorado');
  return (
    <div className="space-y-3">
      <p className="text-xs font-semibold text-zinc-100">Script TrueTrack — cole no &lt;head&gt; de todas as páginas do produto</p>
      <pre className="text-[12px] text-[#d0d2d6] bg-[#161d31] border border-[#404656] rounded-[5px] p-3 whitespace-pre-wrap break-all">{e.tag}</pre>
      <button onClick={() => { onCopiar(e.tag!); setCopiou(true); setTimeout(() => setCopiou(false), 1500); }} className={`${btnAzul} !py-2`}><Copy className="w-4 h-4" /> {copiou ? 'Copiado' : 'Copiar script'}</button>
      {!temGtm && (
        <p className="text-[11px] text-amber-300">O GTM + GA4 deste produto ainda não existem. A tag já grava visitas; o GTM entra por ela sozinho quando for gerado. <button onClick={onGerarGtm} className="underline cursor-pointer">Gerar GTM + GA4 agora</button></p>
      )}
      <p className="text-[11px] text-zinc-400">Se a página já tem o GTM deste produto colado, pode tirar: a tag carrega ele. Não cole os dois scripts do TrueTrack na mesma página.</p>
      <div className="text-[11px] text-zinc-400 space-y-0.5">
        <p>Domínios do produto: {e.dominios.length ? e.dominios.join(', ') : 'nenhum ainda — entram sozinhos quando a página receber visitas'}</p>
        {cadastrados.length > 0 && <p className="text-[#28C76F]">Cadastrados agora pelo script: {cadastrados.map((d) => d.hostname).join(', ')}</p>}
        {ignorados.map((d) => <p key={d.hostname} className="text-zinc-500">{d.hostname}: não cadastrado ({d.motivo})</p>)}
      </div>
    </div>
  );
}
