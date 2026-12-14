'use client';

import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { fetchAuth } from '@/lib/auth';

// ─── Types ────────────────────────────────────────────────────────────────────

export interface Product {
  id: string;
  name: string;
  short_label: string;
  /** Oculto só no menu (Avançado → Ocultar dashboard); segue rastreando. */
  hidden?: boolean;
  created_at: string;
}

interface ProductContextValue {
  products: Product[];
  activeProductId: string | null;  // null = "Todos os produtos"
  activeProduct: Product | null;
  /** Pedaço de URL pronto para qualquer chamada de API: '' ou '&product_id=<nome codificado>'. */
  pq: string;
  setActiveProductId: (id: string | null) => void;
  createProduct: (name: string, shortLabel: string) => Promise<Product | null>;
  deleteProduct: (id: string) => Promise<void>;
  refetchProducts: () => void;
  loading: boolean;
}

// ─── Context ──────────────────────────────────────────────────────────────────

const ProductContext = createContext<ProductContextValue>({
  products: [],
  activeProductId: null,
  activeProduct: null,
  pq: '',
  setActiveProductId: () => {},
  createProduct: async () => null,
  deleteProduct: async () => {},
  refetchProducts: () => {},
  loading: true,
});

const STORAGE_KEY = 'upfiy_active_product';

// ─── Provider ─────────────────────────────────────────────────────────────────

export function ProductProvider({ children }: { children: React.ReactNode }) {
  const [products, setProducts] = useState<Product[]>([]);
  // Lido já na 1ª renderização: os filhos montam (e buscam dados) ANTES dos efeitos deste componente,
  // então restaurar só num efeito fazia toda tela buscar "todos os produtos" primeiro e o produto
  // salvo depois — e a resposta velha podia chegar por último. O provedor só monta no navegador
  // (depois da checagem de sessão do layout), então ler o localStorage aqui é seguro.
  const [activeProductId, setActiveProductIdState] = useState<string | null>(() => {
    try { return localStorage.getItem(STORAGE_KEY) || null; } catch { return null; }
  });
  const [loading, setLoading] = useState(true);

  const fetchProducts = useCallback(async () => {
    try {
      const res = await fetchAuth('/api/products');
      if (!res.ok) return;
      const d = await res.json();
      setProducts(d.products ?? []);
    } catch {
      // keep
    } finally {
      setLoading(false);
    }
  }, []);

  // Load products on mount + restore active product from localStorage
  useEffect(() => {
    fetchProducts();
    try {
      const stored = localStorage.getItem(STORAGE_KEY);
      if (stored) setActiveProductIdState(stored);
    } catch {
      // localStorage unavailable
    }
  }, [fetchProducts]);

  // If stored product was deleted, reset to null
  useEffect(() => {
    if (activeProductId && products.length > 0) {
      const exists = products.some((p) => p.id === activeProductId);
      if (!exists) {
        setActiveProductIdState(null);
        try { localStorage.removeItem(STORAGE_KEY); } catch { /* */ }
      }
    }
  }, [products, activeProductId]);

  const setActiveProductId = (id: string | null) => {
    setActiveProductIdState(id);
    try {
      if (id) localStorage.setItem(STORAGE_KEY, id);
      else localStorage.removeItem(STORAGE_KEY);
    } catch { /* */ }
  };

  const createProduct = async (name: string, shortLabel: string): Promise<Product | null> => {
    try {
      const res = await fetchAuth('/api/products', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'create', name, short_label: shortLabel }),
      });
      if (!res.ok) return null;
      const d = await res.json();
      const product: Product = d.product;
      setProducts((prev) => [...prev, product]);
      return product;
    } catch {
      return null;
    }
  };

  const deleteProduct = async (id: string) => {
    try {
      await fetchAuth(`/api/products?id=${id}`, { method: 'DELETE' });
      setProducts((prev) => prev.filter((p) => p.id !== id));
      if (activeProductId === id) setActiveProductId(null);
    } catch {
      // keep
    }
  };

  const activeProduct = products.find((p) => p.id === activeProductId) ?? null;

  return (
    <ProductContext.Provider value={{
      products,
      activeProductId,
      activeProduct,
      pq: activeProductId ? `&product_id=${encodeURIComponent(activeProductId)}` : '',
      setActiveProductId,
      createProduct,
      deleteProduct,
      refetchProducts: fetchProducts,
      loading,
    }}>
      {children}
    </ProductContext.Provider>
  );
}

// ─── Hook ─────────────────────────────────────────────────────────────────────

export function useProduct() {
  return useContext(ProductContext);
}
