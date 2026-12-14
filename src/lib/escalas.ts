import { d1Query } from '@/lib/d1';

// REGISTRO DE ESCALAS: toda vez que alguém escala uma campanha pelo painel (subir orçamento, duplicar na mesma conta, lateralizar em outras contas),
// fica gravado o que foi feito e como a campanha estava ANTES (3 últimos dias fechados). O monitor da VPS volta nelas 24 h e 3 dias depois,
// compara e avisa no grupo se a escala manteve o resultado. Tabela criada na primeira vez; nada aqui muda campanha sozinho.
export type TipoEscala = 'orcamento' | 'duplicar' | 'lateralizar';
export type Antes = { gasto: number; conv: number; valor: number; roas: number | null; cpa: number | null };
export type Copia = { customerId: string; campaignId: string; nome: string; conta: string };

let tabelaOk = false;
export async function garantirTabelaEscalas() {
  if (tabelaOk) return;
  await d1Query(`CREATE TABLE IF NOT EXISTS upfiy_escalas (
    id INTEGER PRIMARY KEY AUTOINCREMENT, grupo TEXT, tipo TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, usuario TEXT,
    customer_id TEXT NOT NULL, campaign_id TEXT NOT NULL, campanha TEXT, produto TEXT,
    orcamento_antes REAL, orcamento_depois REAL, copias TEXT, antes TEXT, res24 TEXT, res72 TEXT,
    avaliado24 INTEGER NOT NULL DEFAULT 0, avaliado72 INTEGER NOT NULL DEFAULT 0, desfeita INTEGER NOT NULL DEFAULT 0)`);
  await d1Query('CREATE INDEX IF NOT EXISTS idx_escalas_camp ON upfiy_escalas (customer_id, campaign_id, created_at)');
  tabelaOk = true;
}

/** Como a campanha estava: soma dos 3 últimos dias FECHADOS na cópia por hora (a mesma base do Radar e da Fila do dia). */
export async function metricasAntes(customerId: string, campaignId: string): Promise<Antes> {
  const d = (n: number) => new Date(Date.now() - 3 * 3600_000 - n * 86400_000).toISOString().slice(0, 10);
  const r = (await d1Query(
    'SELECT SUM(cost) AS gasto, SUM(conversions) AS conv, SUM(conv_value) AS valor FROM upfiy_campaign_hourly WHERE customer_id = ? AND campaign_id = ? AND date >= ? AND date <= ?',
    [customerId, campaignId, d(3), d(1)]
  ).catch(() => [] as any[]))[0] || {};
  const gasto = Number(r.gasto) || 0, conv = Number(r.conv) || 0, valor = Number(r.valor) || 0;
  return { gasto, conv, valor, roas: gasto > 0 ? valor / gasto : null, cpa: conv > 0 ? gasto / conv : null };
}

export async function registrarEscala(e: {
  grupo: string; tipo: TipoEscala; usuario: string; customerId: string; campaignId: string; campanha: string; produto: string | null;
  orcamentoAntes?: number | null; orcamentoDepois?: number | null; copias?: Copia[];
}): Promise<number> {
  await garantirTabelaEscalas();
  const antes = await metricasAntes(e.customerId, e.campaignId);
  await d1Query(
    `INSERT INTO upfiy_escalas (grupo, tipo, usuario, customer_id, campaign_id, campanha, produto, orcamento_antes, orcamento_depois, copias, antes)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [e.grupo, e.tipo, e.usuario, e.customerId, e.campaignId, e.campanha, e.produto, e.orcamentoAntes ?? null, e.orcamentoDepois ?? null, e.copias ? JSON.stringify(e.copias) : null, JSON.stringify(antes)]
  );
  const r = await d1Query('SELECT last_insert_rowid() AS id');
  return Number(r[0]?.id) || 0;
}

/** Escalas das últimas 24 h por campanha ("cust:camp") — a tela avisa antes de escalar em cima de escala. */
export async function escalasRecentes(ids: string[]): Promise<Record<string, { tipo: string; quando: string; usuario: string }>> {
  await garantirTabelaEscalas();
  const out: Record<string, { tipo: string; quando: string; usuario: string }> = {};
  const limpos = ids.filter((x) => /^\d+:\d+$/.test(x)).slice(0, 100);
  if (!limpos.length) return out;
  const rows = await d1Query(
    `SELECT customer_id || ':' || campaign_id AS k, tipo, created_at, usuario FROM upfiy_escalas
     WHERE desfeita = 0 AND created_at >= datetime('now', '-24 hours') AND customer_id || ':' || campaign_id IN (${limpos.map(() => '?').join(',')})
     ORDER BY created_at DESC`,
    limpos
  );
  for (const r of rows) if (!out[String(r.k)]) out[String(r.k)] = { tipo: String(r.tipo), quando: String(r.created_at), usuario: String(r.usuario || '') };
  return out;
}

export async function listarEscalas(limite = 40) {
  await garantirTabelaEscalas();
  const rows = await d1Query('SELECT id, tipo, created_at, usuario, customer_id, campaign_id, campanha, produto, orcamento_antes, orcamento_depois, copias, antes, res24, res72, desfeita FROM upfiy_escalas ORDER BY id DESC LIMIT ?', [limite]);
  const j = (v: unknown) => { try { return v ? JSON.parse(String(v)) : null; } catch { return null; } };
  return rows.map((r) => ({ ...r, copias: j(r.copias), antes: j(r.antes), res24: j(r.res24), res72: j(r.res72) }));
}
