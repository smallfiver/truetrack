'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { fetchAuthJson } from '@/lib/auth';
import { useProduct } from '@/contexts/ProductContext';
import type { ConfigProduto } from '@/lib/produto-config';

// Config de cada produto (webhooks próprios, GTM/GA4, UTM padrão, URLs por plataforma) para as abas do DASH GERAL.
// Não há rota que devolva todos de uma vez: lê /api/products/config produto a produto, 4 por vez (como a TagUpfiyLista).
export type CfgProduto = {
  produto: string; config: ConfigProduto;
  urls: { plataforma: string; url: string; avisos30d: number; ultimo: string | null }[];
  gtm: { gtm: string; ga4: string } | null; utmGoogle: string; dominios: string[];
};
export type LinhaCfg = { id: string; nome: string; cfg: CfgProduto | null; erro?: boolean };

export function useConfigsGeral() {
  const { products } = useProduct();
  const principais = useMemo(() => products.filter((p) => !p.short_label), [products]);
  const [linhas, setLinhas] = useState<LinhaCfg[]>([]);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let vivo = true;
    setLinhas(principais.map((p) => ({ id: p.id, nome: p.name, cfg: null })));
    (async () => {
      for (let i = 0; i < principais.length; i += 4) {
        const lote = await Promise.all(principais.slice(i, i + 4).map((p) =>
          fetchAuthJson<CfgProduto>(`/api/products/config?product_id=${encodeURIComponent(p.id)}`)
            .then((cfg) => ({ id: p.id, cfg, erro: false }))
            .catch(() => ({ id: p.id, cfg: null, erro: true }))));
        if (!vivo) return;
        setLinhas((atual) => atual.map((l) => { const r = lote.find((x) => x.id === l.id); return r ? { ...l, cfg: r.cfg, erro: r.erro } : l; }));
      }
    })();
    return () => { vivo = false; };
  }, [principais, tick]);
  const recarregar = useCallback(() => setTick((t) => t + 1), []);
  const lidas = linhas.filter((l) => l.cfg || l.erro).length;
  return { linhas, recarregar, carregando: lidas < linhas.length };
}
