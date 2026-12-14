// FRESCOR = a idade de cada dado que o painel mostra. Tipos, limites e textos num lugar só:
// a rota /api/frescor e a linha do topo das telas (IdadeDoDado) leem daqui.
// Arquivo sem dependência de servidor nem de navegador: pode ser importado dos dois lados.

/** Resposta de /api/frescor. Horários em ISO (UTC), ou null quando nunca houve leitura. */
export type Frescor = {
  /** Hora do banco na leitura. As idades são contadas a partir dela, não do relógio do navegador. */
  agora: string;
  vendas: {
    /** Última venda aprovada gravada (purchases, event_name = 'purchase'). */
    ultimaVenda: string | null;
    /** Último aviso de qualquer tipo da plataforma de pagamento (Pix, abandono, recusa, venda…): prova de que o webhook está vivo. */
    ultimoAviso: string | null;
  };
  gasto: {
    /** Última vez que o monitor regravou o gasto do Google de alguma conta ativa (marca SYNC_<conta> em kv_config). */
    em: string | null;
    /** Contas já lidas pelo monitor e não suspensas. Zero = não há conta ativa para ler (não é alerta). */
    contasAtivas: number;
    /** Contas ativas com o gasto sem leitura há mais de LIMITES_MIN.contaAtrasada. */
    atrasadas: number;
    /** Nome de até 5 dessas contas, para o texto de ajuda. */
    quais: string[];
  };
  contas: {
    /** Última leitura de status de alguma conta ativa (ads_account_status.checked_at). */
    em: string | null;
    /** Contas conectadas e ligadas no painel (dentro do filtro). */
    total: number;
    ativas: number;
    /** Contas conectadas que o monitor nunca conseguiu ler (sem status): o gasto delas não aparece no painel. */
    nuncaLidas: number;
  };
  filtro: { produto: string | null; conta: string | null };
};

// LIMITES, em minutos. De quanto em quanto tempo cada fonte chega foi medido no banco em 07/10/2026:
//   - vendas: entram na hora (webhook → Worker → D1);
//   - gasto do Google: o monitor regrava UMA vez por hora cheia em cada conta (a marca SYNC_<conta> guarda "AAAA-MM-DD HH");
//   - status das contas: a cada ~28 min nas ativas, 1 vez por dia nas suspensas.
// Se o monitor passar a ler mais rápido, é só baixar os números daqui.
export const LIMITES_MIN = {
  /** Gasto do Google mais velho que isto = cor de alerta (o monitor pode ter parado). */
  gasto: 90,
  /** Status das contas mais velho que isto = cor de alerta. */
  contas: 60,
  /** O dado que está na tela (vendas) mais velho que isto = cor de alerta: a atualização automática não está rodando. */
  tela: 5,
  /** A etiqueta "gasto de há X" só aparece quando o gasto está pelo menos isto atrás das vendas. */
  etiqueta: 10,
  /** Conta ativa sem leitura de gasto há mais que isto entra na lista "atrasadas". */
  contaAtrasada: 120,
} as const;

/** Textos da ajuda (aparecem ao passar o mouse). Um lugar só, para mudar junto com os limites. */
export const AJUDA = {
  vendas: 'As vendas entram na hora: a plataforma de pagamento avisa o painel.',
  gasto: 'O gasto do Google Ads é lido pelo monitor cerca de 1 vez por hora em cada conta.',
  contas: 'O status das contas e das campanhas é lido a cada ~30 minutos (conta suspensa: 1 vez por dia).',
} as const;

/** "agora", "há 7 min", "há 3 h", "há 2 d". */
export function haQuanto(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return 'agora';
  const m = Math.floor(s / 60);
  if (m < 60) return `há ${m} min`;
  const h = Math.floor(m / 60);
  if (h < 48) return `há ${h} h`;
  return `há ${Math.floor(h / 24)} d`;
}

/** ISO (UTC) → "06/10 20:26" no horário de Brasília. */
export function horaBrt(iso: string | null): string {
  if (!iso) return 'nunca';
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return 'nunca';
  const b = new Date(t - 3 * 3600_000);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(b.getUTCDate())}/${p(b.getUTCMonth() + 1)} ${p(b.getUTCHours())}:${p(b.getUTCMinutes())}`;
}

/** O período escolhido é só o dia de HOJE (horário de Brasília)? Aceita 'today' e o personalizado de hoje a hoje. */
export function periodoEhHoje(periodo: string): boolean {
  if (periodo === 'today') return true;
  const m = /^custom&from=(\d{4}-\d{2}-\d{2})&to=(\d{4}-\d{2}-\d{2})$/.exec(periodo || '');
  if (!m) return false;
  const hoje = new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 10);
  return m[1] === hoje && m[2] === hoje;
}
