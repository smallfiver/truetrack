'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { ChevronDown, Copy, KeyRound, RefreshCw, Webhook } from 'lucide-react';
import { fetchAuthJson } from '@/lib/auth';
import { post } from '@/lib/ui';
import type { WebhookProduto } from '@/lib/produto-config';
import { Painel, btnAzul, copiarTexto, Gaveta, MenuPontos, campoUtmify } from '@/components/dashboard/integracoes/Abas';
import { cartaoWebhook, Logo, nome, nomeWebhook, statusWebhook, tamLogoCartao, urlWebhookProduto } from '@/components/dashboard/IntegracoesDoProduto';
import { useConfigsGeral, type CfgProduto } from '@/components/dashboard/integracoes/useConfigsGeral';
import { ConexoesConteudo } from '@/app/dashboard/conexoes/page';

// Aba "Webhooks" do DASH GERAL igual à UTMify (raio-X REA 09/11/2026):
// esquerda = "Webhooks": um cartão por webhook (logo, nome em negrito, "Status: …", menu ⋮) e "Adicionar Webhook" embaixo,
// que abre a gaveta "Webhooks" (busca + grade de plataformas → formulário → Criar Webhook);
// direita = "Credenciais de API" com "Adicionar Credencial" (gaveta "Criar Credencial de API").
// Diferenças do TrueTrack, de propósito: a lista junta o webhook GERAL de cada plataforma (um por conta, vale para todos os
// produtos) e os webhooks PRÓPRIOS de cada produto; não há "Token do Webhook" (a URL já leva a chave); as credenciais são as
// chaves que Stripe/Whop exigem (/api/pagamentos/chaves). O diagnóstico completo de antes continua embaixo, fechado.
type Nivel = 'verde' | 'amarelo' | 'vermelho' | 'cinza';
type Plataforma = { id: string; nome: string; emUso: boolean; url: string; nivel: Nivel; veredito: string; acao: string | null; vendas7: number };
type Chave = { key: string; rotulo: string; configurada: boolean };
const STATUS: Record<Nivel, [string, string]> = {
  verde: ['Ativado', 'text-[#b4b7bd]'], amarelo: ['Atenção', 'text-[#FF9F43]'], vermelho: ['Sem avisos', 'text-[#EA5455]'], cinza: ['Sem uso', 'text-[#676d7d]'],
};
const GERAL = '__geral__';

function Cartao({ plataforma, titulo, linhas, menu }: { plataforma: string; titulo: string; linhas: React.ReactNode; menu: { rotulo: string; onClick: () => void; perigo?: boolean }[] }) {
  return (
    <div className={cartaoWebhook}>
      <div className="mb-[5.6px]"><Logo p={plataforma} tam={tamLogoCartao} /></div>
      <p className={`${nomeWebhook} pr-8`}>{titulo}</p>
      <div className={`${statusWebhook} space-y-0.5`}>{linhas}</div>
      <div className="absolute right-3 top-3"><MenuPontos itens={menu} /></div>
    </div>
  );
}

export function WebhooksGeral() {
  const [d, setD] = useState<{ plataformas: Plataforma[] } | null>(null);
  const [chaves, setChaves] = useState<Chave[] | null>(null);
  const [apiUtmify, setApiUtmify] = useState<{ url: string; token: string | null } | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [carregando, setCarregando] = useState(false);
  const [gavetaWh, setGavetaWh] = useState(false);
  const [gavetaCred, setGavetaCred] = useState<string | null>(null); // '' = nova; key = editar
  const [diagnostico, setDiagnostico] = useState(false);
  const { linhas, recarregar } = useConfigsGeral();

  const load = useCallback(() => {
    setCarregando(true); setErro(null);
    Promise.all([
      fetchAuthJson<{ plataformas: Plataforma[] }>('/api/conexoes').then(setD),
      fetchAuthJson<{ chaves: Chave[]; apiUtmify?: { url: string; token: string | null } }>('/api/pagamentos/chaves')
        .then((r) => { setChaves(r.chaves); setApiUtmify(r.apiUtmify || null); }),
    ]).catch((e) => setErro(String(e?.message || e))).finally(() => setCarregando(false));
  }, []);
  useEffect(() => { load(); }, [load]);

  const copiar = async (t: string) => {
    const ok = await copiarTexto(t);
    setAviso(ok ? 'URL copiada.' : `Não consegui copiar: selecione e copie com Ctrl+C → ${t}`);
    if (ok) setTimeout(() => setAviso(null), 1800);
  };
  const urlGeral = useCallback((p: string) => d?.plataformas.find((x) => x.id === p)?.url
    || linhas.find((l) => l.cfg)?.cfg?.urls.find((u) => u.plataforma === p)?.url || '', [d, linhas]);

  // Webhook próprio de produto: deletar só tira da lista (a plataforma segue mandando até apagar lá), igual à aba do produto.
  const deletar = async (cfg: CfgProduto, w: WebhookProduto) => {
    if (!window.confirm(`Deletar "${w.nome}"? A ${nome(w.plataforma)} continua mandando até você apagar o webhook lá.`)) return;
    const r = await post('/api/products/config', { product: cfg.produto, config: { ...cfg.config, webhooks: cfg.config.webhooks.filter((x) => x.id !== w.id) } });
    if (!r.ok) { setErro('Não consegui deletar o webhook.'); return; }
    recarregar();
  };
  const apagarChave = async (c: Chave) => {
    if (!window.confirm(`Apagar "${c.rotulo}"? As vendas dessa plataforma param de ser lidas até colar a chave de novo.`)) return;
    const r = await post('/api/pagamentos/chaves', { key: c.key, apagar: true });
    if (!r.ok) { setErro('Não consegui apagar a credencial.'); return; }
    load();
  };

  const emUso = d?.plataformas.filter((p) => p.emUso) || [];
  const proprios = linhas.flatMap((l) => (l.cfg ? l.cfg.config.webhooks.map((w) => ({ cfg: l.cfg!, w })) : []));

  return (
    <div className="space-y-5">
      {erro && <p className="text-sm text-[#EA5455]">{erro}</p>}
      {aviso && <p className="text-xs text-[#28C76F] break-all">{aviso}</p>}
      <div className="grid gap-5 xl:grid-cols-2 items-start">
        <Painel titulo="Webhooks" icone={<Webhook className="w-4 h-4" />}
          acoes={<button onClick={() => { load(); recarregar(); }} title="Conferir de novo" aria-label="Conferir de novo" className="text-[#b4b7bd] hover:text-white cursor-pointer"><RefreshCw className={`w-4 h-4 ${carregando ? 'animate-spin' : ''}`} /></button>}>
          <p className="text-sm text-[#b4b7bd]">Adicione webhooks para se conectar com as plataformas de venda:</p>
          {!d && !erro && <p className="text-xs text-[#676d7d]">Carregando…</p>}
          {d && emUso.length === 0 && proprios.length === 0 && <p className="text-xs text-[#676d7d] py-4 text-center">Nenhum webhook ainda. Clique em <b>Adicionar Webhook</b>.</p>}
          <div className="space-y-[17.5px]">
            {emUso.map((p) => {
              const [rot, cor] = STATUS[p.nivel];
              return (
                <Cartao key={p.id} plataforma={p.id} titulo={`Webhook geral — ${p.nome}`}
                  linhas={<>
                    <p>Status: <span className={cor}>{rot}</span> <span className="text-[#676d7d]">· {p.vendas7} venda(s) em 7 dias · todos os produtos</span></p>
                    {p.acao && <p className="text-xs text-[#FF9F43]">{p.acao}</p>}
                  </>}
                  menu={[{ rotulo: 'Copiar URL', onClick: () => void copiar(p.url) }]} />
              );
            })}
            {proprios.map(({ cfg, w }) => {
              const u = cfg.urls.find((x) => x.plataforma === w.plataforma);
              return (
                <Cartao key={`${cfg.produto}:${w.id}`} plataforma={w.plataforma} titulo={w.nome}
                  linhas={<p>Status: {u?.avisos30d ? 'Ativado' : <span className="text-[#FF9F43]">Aguardando o primeiro aviso</span>} <span className="text-[#676d7d]">· produto {cfg.produto}</span></p>}
                  menu={[
                    { rotulo: 'Copiar URL', onClick: () => void copiar(urlWebhookProduto(w, u?.url || '')) },
                    { rotulo: 'Deletar', onClick: () => void deletar(cfg, w), perigo: true },
                  ]} />
              );
            })}
          </div>
          <button onClick={() => setGavetaWh(true)} className={btnAzul}>Adicionar Webhook</button>
        </Painel>

        <Painel titulo="Credenciais de API" icone={<KeyRound className="w-4 h-4" />}>
          <p className="text-sm text-[#b4b7bd]">Adicione as chaves que algumas plataformas exigem para o painel receber as vendas:</p>
          {!chaves && !erro && <p className="text-xs text-[#676d7d]">Carregando…</p>}
          <div className="space-y-[17.5px]">
            {chaves?.map((c) => (
              <div key={c.key} className={cartaoWebhook}>
                <p className={`${nomeWebhook} pr-8`}>{c.rotulo}</p>
                <p className={statusWebhook}>Status: {c.configurada ? 'Ativado' : <span className="text-[#FF9F43]">Não configurada</span>}</p>
                <div className="absolute right-3 top-3">
                  <MenuPontos itens={[
                    { rotulo: 'Editar', onClick: () => setGavetaCred(c.key) },
                    ...(c.configurada ? [{ rotulo: 'Deletar', onClick: () => void apagarChave(c), perigo: true }] : []),
                  ]} />
                </div>
              </div>
            ))}
            {apiUtmify && (
              <div className={cartaoWebhook}>
                <p className={`${nomeWebhook} pr-8`}>Credencial de API TrueTrack (formato UTMify)</p>
                <p className={statusWebhook}>Para plataforma que manda venda no formato da UTMify e deixa escolher a URL.</p>
                <p className={`${statusWebhook} break-all font-mono text-xs`}>URL: {apiUtmify.url}</p>
                <p className={`${statusWebhook} text-xs`}>Token (cabeçalho <code>x-api-token</code>): {apiUtmify.token ? '••••••••' : <span className="text-[#FF9F43]">sem token ativo — aceita sem cabeçalho</span>}</p>
                <div className="absolute right-3 top-3">
                  <MenuPontos itens={[
                    { rotulo: 'Copiar URL', onClick: () => void copiar(apiUtmify.url) },
                    ...(apiUtmify.token ? [{ rotulo: 'Copiar token', onClick: () => void copiar(apiUtmify.token!) }] : []),
                  ]} />
                </div>
              </div>
            )}
          </div>
          <button onClick={() => setGavetaCred('')} className={btnAzul}>Adicionar Credencial</button>
        </Painel>
      </div>

      <button onClick={() => setDiagnostico(!diagnostico)} className="text-xs text-[#b4b7bd] hover:text-white cursor-pointer flex items-center gap-1">
        <ChevronDown className={`w-3.5 h-3.5 transition-transform ${diagnostico ? 'rotate-180' : ''}`} /> Diagnóstico completo (produtos e contas do Google)
      </button>
      {diagnostico && <ConexoesConteudo />}

      {gavetaWh && <GavetaWebhook linhas={linhas} urlGeral={urlGeral} onCopiar={copiar} onFechar={() => setGavetaWh(false)} onCriou={recarregar} />}
      {gavetaCred !== null && chaves && <GavetaCredencial chaves={chaves} inicial={gavetaCred} onFechar={() => setGavetaCred(null)} onSalvou={() => { setGavetaCred(null); load(); }} />}
    </div>
  );
}

// ── Gaveta "Webhooks": busca + grade de plataformas; ao escolher, o formulário aparece embaixo (como na UTMify) ──
function GavetaWebhook({ linhas, urlGeral, onCopiar, onFechar, onCriou }: {
  linhas: ReturnType<typeof useConfigsGeral>['linhas']; urlGeral: (p: string) => string; onCopiar: (t: string) => void; onFechar: () => void; onCriou: () => void;
}) {
  const [busca, setBusca] = useState('');
  const [plat, setPlat] = useState<string | null>(null);
  const [destino, setDestino] = useState(GERAL);
  const [nomeWh, setNomeWh] = useState('');
  const [criada, setCriada] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  // Lista que o Worker reconhece (vem da config de qualquer produto já lida).
  const todas = useMemo(() => linhas.find((l) => l.cfg)?.cfg?.urls.map((u) => u.plataforma) || [], [linhas]);
  const visiveis = todas.filter((p) => nome(p).toLowerCase().includes(busca.trim().toLowerCase()));
  const cfgDestino = linhas.find((l) => l.id === destino)?.cfg || null;
  const escolher = (p: string) => { setPlat(p); setCriada(null); setErro(null); };

  const criar = async () => {
    if (!plat || !cfgDestino) return;
    setOcupado(true); setErro(null);
    const w: WebhookProduto = { id: `${plat}-${Date.now().toString(36)}`, plataforma: plat, nome: nomeWh.trim() || `${nome(plat)} — ${cfgDestino.produto}`, criadoEm: new Date().toISOString() };
    try {
      const r = await post('/api/products/config', { product: cfgDestino.produto, config: { ...cfgDestino.config, webhook: true, webhooks: [...cfgDestino.config.webhooks, w] } });
      if (!r.ok) throw new Error('Não consegui criar o webhook.');
      // A chave é gerada no servidor: relê para mostrar a URL certa.
      const atual = await fetchAuthJson<CfgProduto>(`/api/products/config?product_id=${encodeURIComponent(destino)}`);
      const salvo = atual.config.webhooks.find((x) => x.id === w.id);
      setCriada(salvo ? urlWebhookProduto(salvo, urlGeral(plat)) : urlGeral(plat));
      onCriou();
    } catch (e) { setErro(String((e as Error)?.message || e)); } finally { setOcupado(false); }
  };

  const url = destino === GERAL && plat ? urlGeral(plat) : criada;
  return (
    <Gaveta titulo="Webhooks" onFechar={onFechar}>
      <p className="text-[#d0d2d6]">Selecione uma plataforma para começar:</p>
      <input autoFocus value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar por plataforma" aria-label="Buscar por plataforma" className={campoUtmify} />
      <div className="flex flex-wrap gap-[8.4px] max-h-[45vh] overflow-y-auto">
        {todas.length === 0 && <p className="text-xs text-[#676d7d]">Carregando as plataformas…</p>}
        {visiveis.map((p) => (
          <button key={p} onClick={() => escolher(p)} aria-pressed={plat === p}
            className={`flex items-center gap-2 px-[14px] py-[9.8px] rounded-[5.88px] border bg-[rgba(130,134,139,0.06)] text-[14px] leading-[20.3px] font-semibold cursor-pointer ${plat === p ? 'border-[#005AE3] text-[#005AE3]' : 'border-[#3b4253] text-[#d0d2d6] hover:border-[#676d7d]'}`}><Logo p={p} tam="h-5 w-5 text-[8px]" />{nome(p)}</button>
        ))}
        {todas.length > 0 && visiveis.length === 0 && <p className="text-xs text-[#676d7d]">Nenhuma plataforma com esse nome. A lista é a que o painel reconhece.</p>}
      </div>

      {plat && (
        <div className="border-t border-[#3b4253] pt-4 space-y-4">
          <label className="block space-y-1">
            <span className="text-[13px] text-[#d0d2d6]">Produto</span>
            <select value={destino} onChange={(e) => { setDestino(e.target.value); setCriada(null); }} className={campoUtmify}>
              <option value={GERAL}>Todos os produtos (webhook geral da conta)</option>
              {linhas.filter((l) => l.cfg).map((l) => <option key={l.id} value={l.id}>{l.nome}</option>)}
            </select>
          </label>
          {destino !== GERAL && !criada && (
            <>
              <label className="block space-y-1">
                <span className="text-[13px] text-[#d0d2d6]">Nome</span>
                <input value={nomeWh} onChange={(e) => setNomeWh(e.target.value)} placeholder="Nome do Webhook" className={campoUtmify} />
              </label>
              <button onClick={criar} disabled={ocupado} className={`${btnAzul} w-full`}>{ocupado ? 'Criando…' : 'Criar Webhook'}</button>
            </>
          )}
          {url && (
            <div className="space-y-2">
              <span className="text-[13px] text-[#d0d2d6]">URL do webhook — cole na {nome(plat)}</span>
              <div className="flex items-center gap-2">
                <input readOnly value={url} aria-label="URL do webhook" onFocus={(e) => e.target.select()} className={`${campoUtmify} font-mono text-xs`} />
                <button onClick={() => onCopiar(url)} aria-label="Copiar URL" className="shrink-0 text-[#d0d2d6] hover:text-white cursor-pointer"><Copy className="w-5 h-5" /></button>
              </div>
              <ol className="text-xs list-decimal pl-4 space-y-1">
                <li>Na {nome(plat)}: Integrações → Webhooks → adicionar.</li>
                <li>{destino === GERAL ? <>Um webhook por <b>conta</b> cobre todos os produtos dela.</> : <>Escolha o produto <b>{cfgDestino?.produto}</b>.</>} Marque <b>todos os eventos</b>.</li>
                <li>O status vira <b>Ativado</b> no primeiro aviso.</li>
              </ol>
            </div>
          )}
          {erro && <p className="text-xs text-[#EA5455]">{erro}</p>}
        </div>
      )}
    </Gaveta>
  );
}

// ── Gaveta "Criar Credencial de API": chave da plataforma (o valor nunca volta para a tela) ──
function GavetaCredencial({ chaves, inicial, onFechar, onSalvou }: { chaves: Chave[]; inicial: string; onFechar: () => void; onSalvou: () => void }) {
  const [key, setKey] = useState(inicial || chaves.find((c) => !c.configurada)?.key || chaves[0]?.key || '');
  const [valor, setValor] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const salvar = async () => {
    setOcupado(true); setErro(null);
    try {
      const r = await post('/api/pagamentos/chaves', { key, value: valor });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || 'Não consegui salvar.');
      onSalvou();
    } catch (e) { setErro(String((e as Error)?.message || e)); } finally { setOcupado(false); }
  };
  const atual = chaves.find((c) => c.key === key);
  return (
    <Gaveta titulo={inicial ? 'Editar Credencial de API' : 'Criar Credencial de API'} onFechar={onFechar}>
      <label className="block space-y-1">
        <span className="text-[13px] text-[#d0d2d6]">Nome</span>
        <select value={key} onChange={(e) => setKey(e.target.value)} disabled={!!inicial} className={campoUtmify}>
          {chaves.map((c) => <option key={c.key} value={c.key}>{c.rotulo}{c.configurada ? ' (já configurada)' : ''}</option>)}
        </select>
      </label>
      <label className="block space-y-1">
        <span className="text-[13px] text-[#d0d2d6]">Valor</span>
        <input type="password" autoComplete="off" value={valor} onChange={(e) => setValor(e.target.value)} placeholder="Cole a chave aqui" className={campoUtmify} />
      </label>
      {atual?.configurada && <p className="text-xs">Já existe uma chave salva: a nova substitui a antiga.</p>}
      <p className="text-xs text-[#676d7d]">A chave fica guardada no painel e nunca volta para a tela.</p>
      {erro && <p className="text-xs text-[#EA5455]">{erro}</p>}
      <button onClick={salvar} disabled={ocupado || !valor.trim()} className={`${btnAzul} w-full`}>{ocupado ? 'Salvando…' : inicial ? 'Salvar Credencial' : 'Criar Credencial'}</button>
    </Gaveta>
  );
}
