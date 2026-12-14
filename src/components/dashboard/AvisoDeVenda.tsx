'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { X } from 'lucide-react';
import { fetchAuthJson } from '@/lib/auth';
import { tocarTipo } from '@/lib/sons';

// Aviso de venda AO VIVO enquanto o painel está aberto: consulta /api/vendas/novas a cada 20 s,
// mostra um cartão no canto, toca um bip e (se permitido) dispara a notificação do navegador.
// Também avisa a página aberta (evento `upfiy:venda`) para ela recarregar os números.
type Item = { id: number; quando: string; evento: string; aprovada: boolean; produto: string; rotulo: string; tipo: string; valor: number; texto: string };
const INTERVALO_MS = 20_000;
const CHAVE_ULTIMO = 'upfiy_ultima_venda_vista';

export function AvisoDeVenda() {
  const [itens, setItens] = useState<Item[]>([]);
  const ultimo = useRef<number>(0);

  useEffect(() => {
    let vivo = true, timer: ReturnType<typeof setTimeout> | null = null;
    const tick = async () => {
      try {
        let emDia = false;
        if (!ultimo.current) {
          // Ponto de partida: o último id visto nesta máquina (não repete aviso ao recarregar), senão o atual.
          const salvo = Number(localStorage.getItem(CHAVE_ULTIMO) || 0);
          const r = await fetchAuthJson<{ ultimo: number }>('/api/vendas/novas?after=0');
          ultimo.current = salvo && r.ultimo - salvo < 200 ? salvo : r.ultimo;
          // Já estou no último id: a 2ª chamada, logo em seguida, só devolveria lista vazia (o servidor responde isso
          // quando after >= último). Na abertura saíam 2 chamadas em sequência; agora sai uma.
          emDia = ultimo.current >= r.ultimo;
        }
        if (!emDia) {
          const r = await fetchAuthJson<{ ultimo: number; itens: Item[] }>(`/api/vendas/novas?after=${ultimo.current}`);
          if (!vivo) return;
          if (r.ultimo > ultimo.current) { ultimo.current = r.ultimo; try { localStorage.setItem(CHAVE_ULTIMO, String(r.ultimo)); } catch { /* ok */ } }
          if (r.itens.length) {
            setItens((atual) => [...r.itens.slice().reverse(), ...atual].slice(0, 5));
            tocarTipo(r.itens.some((x) => x.aprovada) ? 'sale' : 'refund'); // o som que você escolheu em Configurações → Sons
            // A notificação do sistema vem SÓ pelo push (Worker → /api/push/send): disparar
            // também a Notification API aqui dobrava o aviso em quem estava com o painel aberto.
            window.dispatchEvent(new CustomEvent('upfiy:venda', { detail: r.itens }));
          }
        }
      } catch { /* sessão caiu ou rede: tenta no próximo ciclo */ }
      if (vivo) timer = setTimeout(tick, INTERVALO_MS);
    };
    tick();
    return () => { vivo = false; if (timer) clearTimeout(timer); };
  }, []);

  return (
    <>
      {itens.length > 0 && (
        <div className="fixed bottom-20 md:bottom-4 right-4 z-50 space-y-2 w-[320px] max-w-[calc(100vw-2rem)]">
          {itens.map((i) => (
            <div key={i.id} className={`rounded-xl border shadow-2xl p-3 bg-[#161D31] ${i.aprovada ? 'border-[#28C76F]/50' : 'border-amber-400/40'}`}>
              <div className="flex items-start gap-2">
                <span className={`mt-0.5 w-2 h-2 rounded-full shrink-0 ${i.aprovada ? 'bg-[#28C76F] animate-pulse' : 'bg-amber-400'}`} />
                <div className="flex-1 min-w-0">
                  <p className="text-xs text-zinc-100 break-words">{i.texto}</p>
                  <p className="text-[10px] text-zinc-500 mt-0.5">{i.tipo !== 'front' ? `${i.tipo.replace('_', ' ')} · ` : ''}agora</p>
                  <Link href={`/dashboard/products/${encodeURIComponent(i.produto)}`} className="text-[11px] text-[#E4E6EB] hover:underline">abrir dashboard →</Link>
                </div>
                <button onClick={() => setItens((a) => a.filter((x) => x.id !== i.id))} className="text-zinc-500 hover:text-white cursor-pointer"><X className="w-3.5 h-3.5" /></button>
              </div>
            </div>
          ))}
        </div>
      )}
    </>
  );
}
