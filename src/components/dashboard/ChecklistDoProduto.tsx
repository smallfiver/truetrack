'use client';

import { useEffect, useState } from 'react';
import { CheckCircle2, XCircle, RefreshCw } from 'lucide-react';
import { fetchAuthJson } from '@/lib/auth';
import { card } from '@/lib/ui';

type Passo = { chave: string; titulo: string; ok: boolean; detalhe: string };
type Data = { produto: string; passos: Passo[]; prontos: number; total: number };

// Checklist de onboarding: os 5 passos que precisam estar prontos pra um produto
// rastrear e enviar venda pro Google Ads certinho, tudo consultado ao vivo — nada
// fica desatualizado porque não existe cache aqui, só o que o banco diz agora.
export function ChecklistDoProduto({ produtoFixo }: { produtoFixo: string }) {
  const [dados, setDados] = useState<Data | null>(null);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState<string | null>(null);

  const carregar = () => {
    setCarregando(true);
    setErro(null);
    fetchAuthJson<Data>(`/api/products/checklist?product=${encodeURIComponent(produtoFixo)}`)
      .then(setDados)
      .catch((e) => setErro(e?.message || 'Erro ao carregar o checklist.'))
      .finally(() => setCarregando(false));
  };

  useEffect(() => {
    carregar();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [produtoFixo]);

  if (carregando && !dados) return <div className={card}><p className="text-xs text-zinc-400">Carregando checklist…</p></div>;
  if (erro) return <div className={card}><p className="text-xs text-red-400">{erro}</p></div>;
  if (!dados) return null;

  const tudoPronto = dados.prontos === dados.total;

  return (
    <div className="space-y-4">
      <div className={`${card} flex items-center justify-between`}>
        <div>
          <h2 className="text-sm font-semibold text-zinc-100">Checklist de configuração — {dados.produto}</h2>
          <p className="text-xs text-zinc-400 mt-0.5">
            {tudoPronto
              ? 'Tudo certo: este produto está pronto para rastrear e enviar venda ao Google Ads.'
              : `${dados.prontos} de ${dados.total} passos prontos — resolva os pendentes abaixo antes de escalar campanha.`}
          </p>
        </div>
        <button onClick={carregar} className="shrink-0 p-2 rounded-lg border border-white/10 text-zinc-400 hover:text-white hover:border-white/20 cursor-pointer" title="Atualizar">
          <RefreshCw className={`w-4 h-4 ${carregando ? 'animate-spin' : ''}`} />
        </button>
      </div>

      <div className={`${card} space-y-3`}>
        {dados.passos.map((p, i) => (
          <div key={p.chave} className="flex gap-3 items-start">
            <div className="shrink-0 mt-0.5">
              {p.ok ? <CheckCircle2 className="w-5 h-5 text-[#28C76F]" /> : <XCircle className="w-5 h-5 text-red-400" />}
            </div>
            <div className="flex-1 min-w-0">
              <p className={`text-sm font-medium ${p.ok ? 'text-zinc-200' : 'text-red-300'}`}>
                {i + 1}. {p.titulo}
              </p>
              <p className="text-xs text-zinc-400 mt-0.5">{p.detalhe}</p>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
