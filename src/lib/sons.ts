// SONS DE NOTIFICAÇÃO — tocados no navegador/app quando chega aviso novo. Os sons são SINTETIZADOS na hora (sino metálico com parciais
// inarmônicos, rajadas de ruído filtrado para o "clique" mecânico, moedas), então não há arquivo pra baixar; quem quiser pode enviar um som
// próprio. A escolha fica salva neste navegador/app.
// Limite do navegador: só toca depois que a pessoa clicou em algo na página (libera no primeiro clique).

export type SomId = 'chaching' | 'cascata' | 'moeda' | 'sino' | 'cristal' | 'vitoria' | 'suave' | 'pop' | 'alerta' | 'sirene' | 'custom' | 'nenhum';

export const SONS: { id: SomId; rotulo: string }[] = [
  { id: 'chaching', rotulo: 'Caixa registradora' },
  { id: 'cascata', rotulo: 'Jackpot (chuva de moedas)' },
  { id: 'moeda', rotulo: 'Moeda' },
  { id: 'sino', rotulo: 'Sino' },
  { id: 'cristal', rotulo: 'Cristal' },
  { id: 'vitoria', rotulo: 'Vitória' },
  { id: 'suave', rotulo: 'Suave (marimba)' },
  { id: 'pop', rotulo: 'Gota' },
  { id: 'alerta', rotulo: 'Alerta' },
  { id: 'sirene', rotulo: 'Sirene' },
  { id: 'custom', rotulo: 'Meu som (enviado)' },
  { id: 'nenhum', rotulo: 'Sem som' },
];

// Tipos de aviso que o painel gera (upfiy_notifications.type) e o som padrão de cada um.
export const TIPOS_SOM: { tipo: string; rotulo: string; padrao: SomId }[] = [
  { tipo: 'sale', rotulo: 'Venda aprovada', padrao: 'chaching' },
  { tipo: 'refund', rotulo: 'Reembolso', padrao: 'alerta' },
  { tipo: 'chargeback', rotulo: 'Chargeback', padrao: 'sirene' },
  { tipo: 'account_alert', rotulo: 'Alerta de conta', padrao: 'alerta' },
  { tipo: 'account_risk', rotulo: 'Conta em risco', padrao: 'sirene' },
  { tipo: 'policy', rotulo: 'Política do Google', padrao: 'alerta' },
  { tipo: 'sales_stopped', rotulo: 'Vendas paradas', padrao: 'alerta' },
  { tipo: 'cpm_spike', rotulo: 'CPM disparou', padrao: 'pop' },
  { tipo: 'daily_summary', rotulo: 'Resumo do dia', padrao: 'suave' },
  { tipo: '*', rotulo: 'Todos os outros avisos', padrao: 'nenhum' },
];

export type PrefsSom = {
  ativo: boolean;
  volume: number; // 0 a 1
  silenciar: { ativo: boolean; de: string; ate: string };
  porTipo: Record<string, SomId>;
  customNome: string | null;
};

const CHAVE = 'upfiy_sons_v1';
const CHAVE_CUSTOM = 'upfiy_som_custom_v1';
const MAX_CUSTOM = 300 * 1024;

export const prefsPadrao = (): PrefsSom => ({
  ativo: true, volume: 0.7, silenciar: { ativo: false, de: '23:00', ate: '07:00' },
  porTipo: Object.fromEntries(TIPOS_SOM.map((t) => [t.tipo, t.padrao])), customNome: null,
});

export function carregarPrefs(): PrefsSom {
  const base = prefsPadrao();
  try {
    const bruto = localStorage.getItem(CHAVE);
    if (!bruto) return base;
    const p = JSON.parse(bruto);
    return { ...base, ...p, silenciar: { ...base.silenciar, ...(p.silenciar || {}) }, porTipo: { ...base.porTipo, ...(p.porTipo || {}) } };
  } catch { return base; }
}
export function salvarPrefs(p: PrefsSom) { try { localStorage.setItem(CHAVE, JSON.stringify(p)); } catch { /* sem storage */ } }

/** Guarda o áudio enviado (até 300 KB). Devolve mensagem de erro, ou null se deu certo. */
export function salvarSomCustom(arquivo: File): Promise<{ erro: string | null; nome: string | null }> {
  return new Promise((resolve) => {
    if (!/^audio\//.test(arquivo.type)) return resolve({ erro: 'Envie um arquivo de áudio (mp3, wav, ogg).', nome: null });
    if (arquivo.size > MAX_CUSTOM) return resolve({ erro: `Arquivo grande demais (${Math.round(arquivo.size / 1024)} KB). O limite é 300 KB: use um som curto.`, nome: null });
    const r = new FileReader();
    r.onload = () => {
      try { localStorage.setItem(CHAVE_CUSTOM, String(r.result)); resolve({ erro: null, nome: arquivo.name }); }
      catch { resolve({ erro: 'Não coube no armazenamento do navegador.', nome: null }); }
    };
    r.onerror = () => resolve({ erro: 'Não consegui ler o arquivo.', nome: null });
    r.readAsDataURL(arquivo);
  });
}
export function removerSomCustom() { try { localStorage.removeItem(CHAVE_CUSTOM); } catch { /* ok */ } }

// ── Síntese ────────────────────────────────────────────────────────────────
// Três tipos de evento, somados numa linha do tempo e gravados num WAV (tocado como áudio comum, que é o mais compatível):
//   tom   — nota simples (senoide/triângulo/quadrada/serra), com glissando opcional.
//   sino  — metal: vários parciais fora da série harmônica, cada um com seu decaimento (é o que faz soar "sino" e não "bipe").
//   ruido — rajada de ruído filtrado (passa-faixa), para o clique/tranco mecânico da caixa e o chocalho das moedas.
type Parcial = { r: number; g: number; d: number }; // razão da frequência, ganho e quanto dura o decaimento (fração da duração do sino)
type Evento =
  | { k: 'tom'; f: number; f2?: number; t: number; d: number; g?: number; onda?: 'sine' | 'triangle' | 'square' | 'sawtooth' }
  | { k: 'sino'; f: number; t: number; d: number; g?: number; parciais?: Parcial[] }
  | { k: 'ruido'; t: number; d: number; g?: number; hp?: number; lp?: number };

const METAL: Parcial[] = [{ r: 1, g: 1, d: 1 }, { r: 2.0, g: 0.55, d: 0.7 }, { r: 2.76, g: 0.5, d: 0.5 }, { r: 4.07, g: 0.3, d: 0.35 }, { r: 5.4, g: 0.2, d: 0.25 }, { r: 6.8, g: 0.12, d: 0.18 }];
const MOEDA: Parcial[] = [{ r: 1, g: 1, d: 1 }, { r: 2.32, g: 0.6, d: 0.6 }, { r: 4.18, g: 0.35, d: 0.35 }, { r: 6.3, g: 0.18, d: 0.2 }];
const IGREJA: Parcial[] = [{ r: 0.5, g: 0.7, d: 1 }, { r: 1, g: 1, d: 0.95 }, { r: 1.2, g: 0.55, d: 0.8 }, { r: 1.5, g: 0.5, d: 0.7 }, { r: 2, g: 0.45, d: 0.55 }, { r: 2.5, g: 0.3, d: 0.4 }, { r: 4, g: 0.2, d: 0.25 }];
const MARIMBA: Parcial[] = [{ r: 1, g: 1, d: 1 }, { r: 4, g: 0.35, d: 0.3 }, { r: 10, g: 0.08, d: 0.12 }];
const VIDRO: Parcial[] = [{ r: 1, g: 1, d: 1 }, { r: 2.4, g: 0.45, d: 0.55 }, { r: 3.9, g: 0.25, d: 0.35 }, { r: 5.9, g: 0.1, d: 0.2 }];

// Moedas caindo: frequências "aleatórias" fixas (o mesmo som toda vez, sem depender de sorteio).
const clinks = (n: number, de: number, ate: number, g: number): Evento[] =>
  Array.from({ length: n }, (_, i) => {
    const x = (Math.sin(i * 12.9898 + 4.1) * 43758.5453) % 1;
    const y = Math.abs(x);
    return { k: 'sino' as const, f: 3300 + y * 3800, t: de + (ate - de) * (i / Math.max(1, n - 1)) + (y - 0.5) * 0.03, d: 0.12 + y * 0.12, g: g * (0.55 + 0.45 * (1 - y)), parciais: MOEDA };
  });

const RECEITAS: Partial<Record<SomId, Evento[]>> = {
  // Caixa registradora: tecla "ka", tranco da gaveta, "CHING" do sininho e o tilintar das moedas.
  chaching: [
    { k: 'ruido', t: 0, d: 0.05, g: 0.8, hp: 700, lp: 3800 },
    { k: 'tom', f: 150, f2: 55, t: 0, d: 0.13, g: 0.9, onda: 'sine' },
    { k: 'ruido', t: 0.075, d: 0.06, g: 0.65, hp: 1500, lp: 6500 },
    { k: 'sino', f: 2349, t: 0.12, d: 1.15, g: 1, parciais: METAL },
    { k: 'sino', f: 3520, t: 0.125, d: 0.6, g: 0.4, parciais: METAL },
    ...clinks(5, 0.42, 0.78, 0.5),
  ],
  // Jackpot: chuva de moedas com chocalho.
  cascata: [
    { k: 'ruido', t: 0, d: 0.5, g: 0.18, hp: 2500, lp: 9000 },
    { k: 'sino', f: 1568, t: 0, d: 0.8, g: 0.7, parciais: METAL },
    ...clinks(18, 0.05, 1.25, 0.6),
  ],
  moeda: [
    { k: 'sino', f: 3136, t: 0, d: 0.5, g: 0.9, parciais: MOEDA },
    { k: 'sino', f: 4186, t: 0.07, d: 0.6, g: 0.8, parciais: MOEDA },
  ],
  sino: [{ k: 'sino', f: 523, t: 0, d: 1.9, g: 1, parciais: IGREJA }],
  cristal: [
    { k: 'sino', f: 1319, t: 0, d: 0.9, g: 0.8, parciais: VIDRO },
    { k: 'sino', f: 1760, t: 0.1, d: 0.9, g: 0.8, parciais: VIDRO },
    { k: 'sino', f: 2349, t: 0.2, d: 1.2, g: 0.9, parciais: VIDRO },
  ],
  // Vitória: acorde maior subindo, com brilho de sino.
  vitoria: [
    { k: 'tom', f: 523, t: 0, d: 0.35, g: 0.5, onda: 'triangle' }, { k: 'tom', f: 659, t: 0.1, d: 0.35, g: 0.5, onda: 'triangle' },
    { k: 'tom', f: 784, t: 0.2, d: 0.35, g: 0.5, onda: 'triangle' }, { k: 'tom', f: 1047, t: 0.32, d: 0.7, g: 0.6, onda: 'triangle' },
    { k: 'sino', f: 2093, t: 0.32, d: 1.0, g: 0.5, parciais: METAL },
  ],
  suave: [
    { k: 'sino', f: 523, t: 0, d: 0.7, g: 0.9, parciais: MARIMBA },
    { k: 'sino', f: 659, t: 0.11, d: 0.7, g: 0.9, parciais: MARIMBA },
    { k: 'sino', f: 784, t: 0.22, d: 0.9, g: 0.9, parciais: MARIMBA },
  ],
  pop: [{ k: 'tom', f: 420, f2: 1250, t: 0, d: 0.08, g: 1, onda: 'sine' }],
  // Alerta: "ding-dong" descendente, bem audível mas sem ser estridente.
  alerta: [
    { k: 'sino', f: 988, t: 0, d: 0.7, g: 1, parciais: METAL },
    { k: 'sino', f: 740, t: 0.28, d: 0.9, g: 1, parciais: METAL },
  ],
  sirene: [
    { k: 'tom', f: 600, f2: 950, t: 0, d: 0.4, g: 0.35, onda: 'sawtooth' },
    { k: 'tom', f: 950, f2: 600, t: 0.4, d: 0.4, g: 0.35, onda: 'sawtooth' },
    { k: 'tom', f: 600, f2: 950, t: 0.8, d: 0.4, g: 0.35, onda: 'sawtooth' },
  ],
};

const TAXA = 44100;
const cacheWav = new Map<string, string>();

function fim(e: Evento): number { return e.t + e.d; }

function gerarWav(som: SomId): string | null {
  const eventos = RECEITAS[som];
  if (!eventos) return null;
  const guardado = cacheWav.get(som);
  if (guardado) return guardado;
  const N = Math.ceil((Math.max(...eventos.map(fim)) + 0.08) * TAXA);
  const buf = new Float32Array(N);

  for (const e of eventos) {
    const ini = Math.floor(e.t * TAXA), len = Math.floor(e.d * TAXA);
    const g = e.g ?? 1;
    if (e.k === 'sino') {
      for (const p of e.parciais ?? METAL) {
        const f = e.f * p.r;
        if (f > TAXA / 2.2) continue;
        const dur = Math.max(0.03, e.d * p.d), k = 6.9 / dur; // queda de 60 dB em `dur`
        const passo = (2 * Math.PI * f) / TAXA;
        const n = Math.min(Math.floor(dur * 1.1 * TAXA), N - ini);
        for (let i = 0; i < n; i++) {
          const t = i / TAXA;
          buf[ini + i] += Math.sin(passo * i) * Math.exp(-k * t) * Math.min(1, t / 0.0015) * g * p.g;
        }
      }
    } else if (e.k === 'tom') {
      let fase = 0;
      for (let i = 0; i < len && ini + i < N; i++) {
        const frac = i / len;
        fase += (2 * Math.PI * (e.f2 ? e.f + (e.f2 - e.f) * frac : e.f)) / TAXA;
        const x = (((fase / (2 * Math.PI)) % 1) + 1) % 1;
        const onda = e.onda ?? 'sine';
        const v = onda === 'triangle' ? 4 * Math.abs(x - 0.5) - 1 : onda === 'square' ? (x < 0.5 ? 1 : -1) : onda === 'sawtooth' ? 2 * x - 1 : Math.sin(fase);
        buf[ini + i] += v * Math.min(1, i / TAXA / 0.006) * Math.pow(1 - frac, 2) * g;
      }
    } else {
      // Ruído branco (gerador congruencial: sempre igual) passado por passa-alta e passa-baixa de um polo.
      let semente = 12345 + ini, lpY = 0, hpY = 0;
      const aLp = 1 - Math.exp((-2 * Math.PI * (e.lp ?? 6000)) / TAXA);
      const aHp = 1 - Math.exp((-2 * Math.PI * (e.hp ?? 300)) / TAXA);
      const k = 6.9 / e.d;
      for (let i = 0; i < len && ini + i < N; i++) {
        semente = (semente * 1664525 + 1013904223) >>> 0;
        const x = (semente / 4294967296) * 2 - 1;
        lpY += aLp * (x - lpY);
        hpY += aHp * (lpY - hpY);
        buf[ini + i] += (lpY - hpY) * 2 * Math.exp(-k * (i / TAXA)) * Math.min(1, i / TAXA / 0.0008) * g;
      }
    }
  }

  let pico = 0;
  for (const v of buf) pico = Math.max(pico, Math.abs(v));
  const ganho = pico > 0 ? 0.88 / pico : 1;
  const pcm = new Int16Array(N);
  for (let i = 0; i < N; i++) pcm[i] = Math.max(-1, Math.min(1, buf[i] * ganho)) * 32767;
  const cab = new ArrayBuffer(44), dv = new DataView(cab);
  const txt = (o: number, s: string) => { for (let i = 0; i < s.length; i++) dv.setUint8(o + i, s.charCodeAt(i)); };
  txt(0, 'RIFF'); dv.setUint32(4, 36 + pcm.byteLength, true); txt(8, 'WAVE'); txt(12, 'fmt '); dv.setUint32(16, 16, true); dv.setUint16(20, 1, true);
  dv.setUint16(22, 1, true); dv.setUint32(24, TAXA, true); dv.setUint32(28, TAXA * 2, true); dv.setUint16(32, 2, true); dv.setUint16(34, 16, true);
  txt(36, 'data'); dv.setUint32(40, pcm.byteLength, true);
  const url = URL.createObjectURL(new Blob([cab, pcm], { type: 'audio/wav' }));
  cacheWav.set(som, url);
  return url;
}

/** Libera o áudio no primeiro clique. Com <audio> não precisa de nada além do clique que o navegador já conta; fica só por compatibilidade. */
export function liberarAudioNoPrimeiroClique() { /* nada a preparar */ }

/** Toca um som agora (o teste do botão ▶ e o aviso real usam a mesma função). Devolve o motivo se o navegador recusar, ou null se tocou. */
export async function tocar(som: SomId, volume = 0.7): Promise<string | null> {
  if (som === 'nenhum' || typeof window === 'undefined') return null;
  try {
    const url = som === 'custom' ? localStorage.getItem(CHAVE_CUSTOM) : gerarWav(som);
    if (!url) return som === 'custom' ? 'Nenhum som seu foi enviado ainda.' : 'Som desconhecido.';
    const a = new Audio(url);
    a.volume = Math.max(0, Math.min(1, volume));
    await a.play();
    return null;
  } catch (e: any) {
    return e?.name === 'NotAllowedError' ? 'o navegador bloqueou o áudio: clique em qualquer lugar da página e tente de novo' : String(e?.message || e?.name || e);
  }
}

const minutos = (hhmm: string) => { const [h, m] = hhmm.split(':').map(Number); return (h || 0) * 60 + (m || 0); };
function noSilencio(p: PrefsSom) {
  if (!p.silenciar.ativo) return false;
  const d = new Date(); const agora = d.getHours() * 60 + d.getMinutes();
  const de = minutos(p.silenciar.de), ate = minutos(p.silenciar.ate);
  return de <= ate ? agora >= de && agora < ate : agora >= de || agora < ate; // janela que passa da meia-noite (23:00 → 07:00)
}

// Várias partes do painel escutam os avisos: o mesmo aviso não pode tocar duas vezes, e uma rajada (várias vendas juntas)
// toca um som só.
const jaTocou = new Set<string>();
let ultimoSom = 0;
const ultimoPorTipo = new Map<string, number>();
export function tocarParaNotificacao(n: { id: string; type: string }) {
  if (jaTocou.has(n.id)) return;
  jaTocou.add(n.id);
  if (jaTocou.size > 500) jaTocou.clear();
  tocarTipo(n.type);
}

/** Toca o som que a pessoa escolheu para esse tipo de aviso (respeita "sem som", volume e horário de silêncio). Serve a qualquer parte do painel. */
export function tocarTipo(tipo: string) {
  const p = carregarPrefs();
  if (!p.ativo || noSilencio(p)) return;
  const som = p.porTipo[tipo] ?? p.porTipo['*'] ?? 'nenhum';
  const agora = Date.now();
  // Venda chega por dois caminhos (aviso em tempo real e consulta do painel): um som só por venda, não dois.
  const janela = tipo === 'sale' ? 8000 : 1500;
  if (som === 'nenhum' || agora - ultimoSom < 1500 || agora - (ultimoPorTipo.get(tipo) ?? 0) < janela) return;
  ultimoSom = agora;
  ultimoPorTipo.set(tipo, agora);
  void tocar(som, p.volume);
}
