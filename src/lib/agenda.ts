import { d1Query } from '@/lib/d1';

// AGENDA DE ORÇAMENTO POR HORÁRIO: "das 09h às 13h (Brasília) o orçamento sobe X%, depois volta ao normal". Quem executa é o monitor da VPS
// (a cada rodada: dentro da janela põe o valor alto, fora dela põe o valor base; se uma rodada falhar, a seguinte corrige). Aqui só se guarda a regra.
// Uma regra por campanha. Só vale para orçamento PRÓPRIO da campanha (orçamento compartilhado muda várias campanhas de uma vez: recusado).
// Salvaguarda geral: kv AGENDA_PAUSADA = 1 desliga todas as agendas de uma vez (o monitor para de mexer).
export type Regra = {
  id: number; customer_id: string; campaign_id: string; campanha: string; base: number; boost: number; hora_ini: number; hora_fim: number;
  dias: number[] | null; ativo: number; estado: 'base' | 'subido'; atualizado: string | null;
};

let tabelasOk = false;
export async function garantirTabelasAgenda() {
  if (tabelasOk) return;
  await d1Query(`CREATE TABLE IF NOT EXISTS upfiy_agenda (
    id INTEGER PRIMARY KEY AUTOINCREMENT, customer_id TEXT NOT NULL, campaign_id TEXT NOT NULL, campanha TEXT, base REAL NOT NULL, boost REAL NOT NULL,
    hora_ini INTEGER NOT NULL, hora_fim INTEGER NOT NULL, dias TEXT, ativo INTEGER NOT NULL DEFAULT 1, estado TEXT NOT NULL DEFAULT 'base',
    atualizado TEXT, criado_por TEXT, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, UNIQUE (customer_id, campaign_id))`);
  await d1Query(`CREATE TABLE IF NOT EXISTS upfiy_agenda_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT, regra_id INTEGER, quando TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, acao TEXT, antes REAL, depois REAL, ok INTEGER, erro TEXT)`);
  tabelasOk = true;
}

const j = (v: unknown) => { try { return v ? JSON.parse(String(v)) : null; } catch { return null; } };
export async function regrasDasCampanhas(ids: string[]): Promise<Record<string, Regra>> {
  await garantirTabelasAgenda();
  const limpos = ids.filter((x) => /^\d+:\d+$/.test(x)).slice(0, 100);
  const out: Record<string, Regra> = {};
  if (!limpos.length) return out;
  const rows = await d1Query(`SELECT * FROM upfiy_agenda WHERE customer_id || ':' || campaign_id IN (${limpos.map(() => '?').join(',')})`, limpos);
  for (const r of rows) out[`${r.customer_id}:${r.campaign_id}`] = { ...(r as any), dias: j(r.dias) };
  return out;
}
