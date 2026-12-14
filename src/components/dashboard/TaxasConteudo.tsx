'use client';

import { useCallback, useEffect, useState } from 'react';
import { MoreVertical } from 'lucide-react';
import { Gaveta } from '@/components/dashboard/PecasUtmify';
import { fetchAuth, fetchAuthJson } from '@/lib/auth';
import { card, inp, post } from '@/lib/ui';

// "Taxas" no desenho da UTMify (09/11/2026; raio-X em Segundo-Cerebro/Projects/TrueTrack/referencia-utmify-layout.md).
// Usa só o que o TrueTrack já calcula: imposto sobre o faturamento e sobre o gasto em anúncios (upfiy_tax_configs) e a taxa
// por venda de cada plataforma (kv FIN_FEE_<plataforma>). Fora por enquanto (conta nova de lucro): base "Valor de Comissão",
// taxa de valor fixo, taxa por forma de pagamento e o cartão "Custo de Produtos".
type Imposto = { id: string; name: string; rate: number; calculation_base: string; is_active: boolean };
type Plataforma = { platform: string; fee_pct: number; source: string };
const PLATAFORMAS: Record<string, string> = { kirvano: 'Kirvano', perfectpay: 'PerfectPay', kiwify: 'Kiwify', hotmart: 'Hotmart', monetizze: 'Monetizze', braip: 'Braip', eduzz: 'Eduzz', cartpanda: 'CartPanda' };
const pct = (v: number) => `${v.toFixed(2).replace('.', ',')}%`;
const btnContorno = 'h-[38px] px-5 rounded-[5px] border border-[#d0d2d6]/70 text-[13px] font-semibold text-[#d0d2d6] hover:bg-white/5 cursor-pointer';
const rotulo = 'block text-[12px] font-medium text-[#d0d2d6] mb-1.5';
const lerNumero = (s: string) => Number(s.replace('%', '').replace(',', '.').trim());

function Item({ titulo, linhas, onApagar }: { titulo: string; linhas: string[]; onApagar: () => void }) {
  const [menu, setMenu] = useState(false);
  return (
    <div className="relative border border-[#404656] rounded-md px-[18px] py-4">
      <p className="text-[13px] font-semibold text-[#d0d2d6]">{titulo}</p>
      {linhas.map((l) => <p key={l} className="text-[12px] text-[#b4b7bd] mt-0.5">{l}</p>)}
      <button onClick={() => setMenu(!menu)} aria-label="Opções" className="absolute top-3 right-2 text-[#676d7d] hover:text-white cursor-pointer"><MoreVertical className="w-4 h-4" /></button>
      {menu && (
        <>
          <div className="fixed inset-0 z-20" onClick={() => setMenu(false)} />
          <div className="absolute right-2 top-9 z-30 bg-[#283046] border border-[#3b4253] rounded-md shadow-xl py-1">
            <button onClick={() => { setMenu(false); onApagar(); }} className="px-4 py-1.5 text-xs text-[#EA5455] hover:bg-white/5 cursor-pointer">Apagar</button>
          </div>
        </>
      )}
    </div>
  );
}

export function TaxasConteudo() {
  const [impostos, setImpostos] = useState<Imposto[]>([]);
  const [plataformas, setPlataformas] = useState<Plataforma[]>([]);
  const [erro, setErro] = useState<string | null>(null);
  const [janela, setJanela] = useState<null | 'imposto' | 'gasto' | 'taxa'>(null);
  const [f, setF] = useState({ nome: '', valor: '', plataforma: 'kirvano' });

  const load = useCallback(async () => {
    setErro(null);
    try {
      const [t, fin] = await Promise.all([
        fetchAuthJson<{ taxes: Imposto[] }>('/api/taxes'),
        // shortcut: lista as plataformas com venda nos últimos 90 dias; uma configurada sem venda nesse tempo não aparece (dá para recadastrar em "Adicionar Taxa").
        fetchAuthJson<{ platforms: Plataforma[] }>('/api/financeiro?range=90d'),
      ]);
      setImpostos((t.taxes || []).filter((x) => x.is_active));
      setPlataformas(fin.platforms || []);
    } catch (e) { setErro(String((e as Error)?.message || e)); }
  }, []);
  useEffect(() => { load(); }, [load]);

  const abrir = (j: 'imposto' | 'gasto' | 'taxa') => { setF({ nome: '', valor: '', plataforma: 'kirvano' }); setErro(null); setJanela(j); };
  const salvar = async () => {
    const valor = lerNumero(f.valor);
    if (!(valor > 0 && valor < 100)) { setErro('Informe uma porcentagem entre 0 e 100.'); return; }
    const res = janela === 'taxa'
      ? await post('/api/financeiro', { platform: f.plataforma, pct: valor })
      : await post('/api/taxes', { name: f.nome.trim() || (janela === 'gasto' ? 'Imposto sobre anúncios' : 'Imposto'), type: 'tax', rate: valor, calculation_base: janela === 'gasto' ? 'spending' : 'revenue' });
    if (!res.ok) { const b = await res.json().catch(() => ({})); setErro(b.error || 'Não foi possível salvar.'); return; }
    setJanela(null); load();
  };
  const apagarImposto = async (i: Imposto) => {
    if (!window.confirm(`Apagar "${i.name}"?`)) return;
    const res = await fetchAuth(`/api/taxes?id=${encodeURIComponent(i.id)}`, { method: 'DELETE' });
    if (!res.ok) setErro('Não foi possível apagar.'); else load();
  };
  // Taxa 0 = sem taxa: o cálculo ignora plataforma com 0 (lib/taxas-plataforma).
  const apagarTaxa = async (p: Plataforma) => {
    if (!window.confirm(`Tirar a taxa da ${PLATAFORMAS[p.platform] || p.platform}?`)) return;
    const res = await post('/api/financeiro', { platform: p.platform, pct: 0 });
    if (!res.ok) setErro('Não foi possível apagar.'); else load();
  };

  const sobreVenda = impostos.filter((i) => i.calculation_base !== 'spending');
  const sobreGasto = impostos.filter((i) => i.calculation_base === 'spending');
  const taxas = plataformas.filter((p) => p.source === 'configurada' && p.fee_pct > 0);
  const titulo = janela === 'taxa' ? 'Adicionar Taxa' : janela === 'gasto' ? 'Imposto sobre gastos em anúncios' : 'Adicionar Imposto';

  return (
    <div className="p-4 sm:p-6 grid gap-6 lg:grid-cols-2 items-start">
      {erro && !janela && <p className="lg:col-span-2 text-sm text-[#EA5455]">{erro}</p>}

      <div className="space-y-7">
      <section className={`${card} !p-0`}>
        <header className="flex items-center justify-between mx-[14px] px-[21px] py-3 border-b border-[#3b4253]">
          <h2 className="text-[18px] font-medium text-[#d0d2d6]">Imposto</h2>
          <button onClick={() => abrir('imposto')} className={btnContorno}>Adicionar Imposto</button>
        </header>
        <div className="px-[35px] pt-6 pb-8 space-y-4">
          <p className="text-[13px] text-[#b4b7bd]">Configure o imposto dos seus produtos:</p>
          {sobreVenda.map((i) => <Item key={i.id} titulo={i.name} linhas={[`Alíquota: ${pct(i.rate)}`, 'Sobre o valor de faturamento']} onApagar={() => apagarImposto(i)} />)}
          <div className="flex items-center justify-between">
            <p className="text-[13px] font-semibold text-[#d0d2d6]">Imposto sobre gastos em anúncios (Google)</p>
            <button onClick={() => abrir('gasto')} className={btnContorno}>Adicionar</button>
          </div>
          {sobreGasto.map((i) => <Item key={i.id} titulo={i.name} linhas={[`Alíquota: ${pct(i.rate)}`, 'Sobre o gasto com anúncios']} onApagar={() => apagarImposto(i)} />)}
          {impostos.length === 0 && <p className="text-[12px] text-[#676d7d]">Nenhum imposto configurado.</p>}
        </div>
      </section>

      <section className={`${card} !p-0`}>
        <header className="flex items-center justify-between mx-[14px] px-[21px] py-3 border-b border-[#3b4253]">
          <h2 className="text-[18px] font-medium text-[#d0d2d6]">Taxas</h2>
          <button onClick={() => abrir('taxa')} className={btnContorno}>Adicionar Taxa</button>
        </header>
        <div className="px-[35px] pt-6 pb-8 space-y-4">
          <p className="text-[13px] text-[#b4b7bd]">Configure taxas adicionais:</p>
          {taxas.map((p) => <Item key={p.platform} titulo={`Taxa ${PLATAFORMAS[p.platform] || p.platform}`} linhas={[`Taxa por venda: ${pct(p.fee_pct)}`, 'Sobre o valor de faturamento · todas as formas de pagamento']} onApagar={() => apagarTaxa(p)} />)}
          {taxas.length === 0 && <p className="text-[12px] text-[#676d7d]">Nenhuma taxa configurada.</p>}
        </div>
      </section>
      </div>

      {/* Gaveta da direita, como as da UTMify (Adicionar Imposto / Adicionar Taxa), botão azul largo no fim */}
      <Gaveta aberta={janela !== null} onFechar={() => setJanela(null)} titulo={titulo}
        botao={janela === 'taxa' ? 'Adicionar Taxa' : 'Adicionar Imposto'} onBotao={salvar}>
        <div className="space-y-4">
          {janela === 'taxa' ? (
            <label className="block"><span className={rotulo}>Plataforma</span>
              <select value={f.plataforma} onChange={(e) => setF({ ...f, plataforma: e.target.value })} className={`${inp} w-full cursor-pointer`}>
                {Object.entries(PLATAFORMAS).map(([v, r]) => <option key={v} value={v}>{r}</option>)}
              </select>
            </label>
          ) : (
            <label className="block"><span className={rotulo}>Nome</span>
              <input value={f.nome} onChange={(e) => setF({ ...f, nome: e.target.value })} placeholder={janela === 'gasto' ? 'Imposto Google' : 'Imposto'} className={`${inp} w-full`} />
            </label>
          )}
          <label className="block"><span className={rotulo}>Regra de Cálculo</span>
            <select disabled className={`${inp} w-full`}><option>{janela === 'gasto' ? 'Valor do gasto em anúncios' : 'Valor de Faturamento'}</option></select>
          </label>
          <label className="block"><span className={rotulo}>{janela === 'taxa' ? 'Taxa por venda' : 'Alíquota'}</span>
            <input value={f.valor} onChange={(e) => setF({ ...f, valor: e.target.value })} placeholder="2,75%" inputMode="decimal" className={`${inp} w-full`} />
          </label>
          {erro && <p className="text-xs text-[#EA5455]">{erro}</p>}
        </div>
      </Gaveta>
    </div>
  );
}
