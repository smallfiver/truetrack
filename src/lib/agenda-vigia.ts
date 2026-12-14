// Quando o vigia (servidor, vps-ads-monitor/monitor.py) manda cada relatório no WhatsApp. Espelha o código de lá:
// horas FIXAS no código (pulso 9/12/23, resumo de ontem 8h) e horas que ele lê do kv_config (as outras).
// Se mudar uma hora fixa no monitor.py, mude aqui também.

export type PadraoRelatorio = 'lucro' | 'resumo' | 'criativos';
export type ItemAgenda = { hora: number; padrao: PadraoRelatorio; titulo: string; onde: string; kv: string | null };

/** Chaves do kv_config que o vigia lê para os horários (só leitura aqui). */
export const KV_VIGIA = ['CRIATIVOS_PARCIAL_HORAS', 'CRIATIVOS_HORA', 'AVISO_CRIATIVOS', 'GRUPO_CRIATIVOS', 'RELATORIO_HORA', 'RELATORIO_PRODUTOS'] as const;
export type KvVigia = Partial<Record<(typeof KV_VIGIA)[number], string>>;

const PULSO_HORARIOS = [9, 12, 23]; // monitor.py PULSO_HORARIOS (fixo)
const RESUMO_ONTEM = 8;             // monitor.py daily_summary (fixo)

const inteiro = (v: string | undefined, padrao: number) => { const n = parseInt(String(v ?? ''), 10); return Number.isFinite(n) && n >= 0 && n <= 23 ? n : padrao; };

export function agendaVigia(kv: KvVigia): ItemAgenda[] {
  const itens: ItemAgenda[] = [];
  for (const h of PULSO_HORARIOS) itens.push({ hora: h, padrao: 'lucro', titulo: 'Status de lucro do dia (parcial)', onde: 'grupo principal', kv: null });
  itens.push({ hora: RESUMO_ONTEM, padrao: 'resumo', titulo: 'Resumo de ontem', onde: 'grupo principal', kv: null });
  let produtos: string[] = ['MM-ITALIANO'];
  try { const p = JSON.parse(kv.RELATORIO_PRODUTOS || 'null'); if (Array.isArray(p) && p.length) produtos = p.map(String); } catch { /* padrão */ }
  itens.push({ hora: inteiro(kv.RELATORIO_HORA, 8), padrao: 'resumo', titulo: `Relatório do produto (${produtos.join(', ')})`, onde: 'grupo principal', kv: 'RELATORIO_HORA' });
  const criativosOn = (kv.AVISO_CRIATIVOS || '').toLowerCase() !== 'off' && !!(kv.GRUPO_CRIATIVOS || '').trim();
  if (criativosOn) {
    let parcial = [15, 18];
    const lidas = String(kv.CRIATIVOS_PARCIAL_HORAS ?? '15,18').split(',').filter((h) => h.trim()).map((h) => Number(h));
    if (lidas.every((h) => Number.isInteger(h))) parcial = lidas; // igual ao vigia: valor inválido volta ao padrão
    for (const h of parcial) itens.push({ hora: h, padrao: 'criativos', titulo: 'Criativos que mais vendem hoje (curto)', onde: 'grupo de criativos', kv: 'CRIATIVOS_PARCIAL_HORAS' });
    itens.push({ hora: inteiro(kv.CRIATIVOS_HORA, 23), padrao: 'criativos', titulo: 'Ranking completo de criativos', onde: 'grupo de criativos', kv: 'CRIATIVOS_HORA' });
  }
  return itens.sort((a, b) => a.hora - b.hora);
}
