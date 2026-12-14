import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/supabase';
import {
  listPlayersCached, playerStats, vturbSwr, vturbSwrFresco,
  VturbNotConfiguredError, PLAY_RATE_TARGET, PITCH_TARGET, type Player,
} from '@/lib/vturb';
import { periodFromRange } from '../_range';
import { lerPeriodo } from '@/lib/periodo';

// Quantas chamadas à VTurb ao mesmo tempo (somando todos os períodos pedidos na mesma hora).
// Medido em 07/10/2026 com os 40 players: 5 → 8 → 12 → 20 → 40 juntas, sem nenhum 429 nem 5xx.
// Com 40 o tempo de cada chamada já sobe (mediana 0,7 s → 1,0 s), então o teto fica em 20.
// A cota da chave é de 450 consultas por minuto (/quota/usage); uma visão geral gasta 41.
const CONCORRENCIA = 20;
/** Um player travado não segura a tela: passou disso tenta mais uma vez; se travar de novo, entra em `errors` e o resto segue. */
const TEMPO_LIMITE_MS = 5_000;
/** Dentro deste prazo devolve o guardado sem falar com a VTurb (igual a antes). */
const FRESCO_MS = 5 * 60_000;
/** Passado o "fresco": devolve o guardado na hora e atualiza por trás, até este limite. */
const VELHO_HOJE_MS = 30 * 60_000;      // período que inclui hoje (o número ainda está mudando)
const VELHO_FECHADO_MS = 24 * 3600_000; // período já fechado (ontem para trás)

let ativos = 0;
const fila: (() => void)[] = [];
async function comVaga<T>(fn: () => Promise<T>): Promise<T> {
  if (ativos >= CONCORRENCIA) await new Promise<void>((r) => fila.push(r));
  else ativos++;
  try {
    return await fn();
  } finally {
    const proximo = fila.shift();
    if (proximo) proximo(); // a vaga passa direto para quem estava esperando
    else ativos--;
  }
}

/** Uma segunda tentativa só para falha passageira (tempo limite, rede, 5xx). 429 e 4xx não repetem. */
async function statsDoPlayer(p: Player, startDate: string, endDate: string) {
  const chamar = () => comVaga(() => playerStats(p, startDate, endDate, { timeoutMs: TEMPO_LIMITE_MS }));
  try {
    return await chamar();
  } catch (err: any) {
    const msg = String(err?.message ?? err);
    if (err instanceof VturbNotConfiguredError || /HTTP 4\d\d/.test(msg)) throw err;
    await new Promise((r) => setTimeout(r, 300));
    return chamar();
  }
}

async function montar(startDate: string, endDate: string, days: number, forcar: boolean) {
  const players = await listPlayersCached(forcar);
  // Só os 40 players mais recentes, como sempre foi (a conta tem centenas de vídeos antigos).
  const recent = [...players].sort((a, b) => String(b.created_at).localeCompare(String(a.created_at))).slice(0, 40);
  const res = await Promise.allSettled(recent.map((p) => statsDoPlayer(p, startDate, endDate)));
  const rows: any[] = [];
  const errors: string[] = [];
  res.forEach((r, j) => {
    const p = recent[j];
    if (r.status === 'fulfilled') {
      if (r.value.views > 0 || r.value.plays > 0) {
        rows.push({ id: p.id, name: p.name, duration: p.duration, pitch_time: p.pitch_time, ...r.value });
      }
    } else errors.push(`${p.name}: ${r.reason?.message ?? r.reason}`);
  });
  // Sem token não há resposta parcial: é a tela de "conecte a VTurb".
  const semToken = res.find((r) => r.status === 'rejected' && r.reason instanceof VturbNotConfiguredError) as PromiseRejectedResult | undefined;
  if (semToken) throw semToken.reason;
  rows.sort((a, b) => b.views - a.views);
  const data = {
    players: rows,
    total_players: players.length,
    targets: { play_rate: PLAY_RATE_TARGET, pitch_rate: PITCH_TARGET },
    errors: errors.slice(0, 3),
    period: { startDate, endDate, days },
  };
  // Faltou algum player: guarda só por 30 s, para a próxima abertura já tentar completar.
  return { data, degradado: errors.length > 0 };
}

// GET /api/vturb/overview?range=today|yesterday|7d|14d|30d   (&fresh=1 busca tudo de novo na VTurb)
// Todas as VSLs com o funil do período (play rate, retenção até o pitch, cliques, vendas).
export async function GET(request: NextRequest) {
  const sp = new URL(request.url).searchParams;
  const { startDate, endDate, days } = lerPeriodo(sp, 7);
  const forcar = sp.get('fresh') === '1';
  const key = `${startDate}:${endDate}`;

  // Nada fresco guardado: já vai buscando a lista de players enquanto confere o login (~0,2 s a menos).
  if (forcar || !vturbSwrFresco(key, FRESCO_MS)) listPlayersCached().catch(() => {});

  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  try {
    const hoje = new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 10);
    const r = await vturbSwr(key, () => montar(startDate, endDate, days, forcar), {
      frescoMs: FRESCO_MS,
      velhoMs: endDate >= hoje ? VELHO_HOJE_MS : VELHO_FECHADO_MS,
      forcar,
    });
    // `atualizado_em` = quando a VTurb foi lida; `atualizando` = há uma leitura nova a caminho.
    return NextResponse.json({ ...r.data, atualizado_em: new Date(r.at).toISOString(), atualizando: r.atualizando });
  } catch (err: any) {
    if (err instanceof VturbNotConfiguredError) return NextResponse.json({ notConfigured: true }, { status: 200 });
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
