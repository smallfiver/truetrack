import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/supabase';
import { d1Query } from '@/lib/d1';
import { contaEstaSuspensa } from '@/lib/google-ads-d1';

// Executa de VERDADE UM item de um plano montado pelas ferramentas de ação do agente geral
// (subir_campanha_*). Gate igual ao de /api/products/ia/executar: só roda depois do clique em
// "Confirmar" na tela — a IA nunca chama esta rota sozinha. A tela chama esta rota UMA VEZ POR ITEM,
// com pausa humanizada entre as chamadas (ritmo entre contas fica no cliente, não aqui — assim um
// plano com várias contas nunca é cortado pelo tempo máximo da rota). Reaproveita
// /api/products/duplicar-campanha (motor já testado), com validateOnly antes de criar.
export const maxDuration = 120;
const MAX_IDADE_MS = 30 * 60_000; // prévia velha: peça uma nova (contas podem ter mudado de status)

type Item = { customer_id: string; nome: string; criativos: string[]; url_final?: string };
type Payload = { produto: string; modo: 'padrao' | 'teste_qualificacao' | 'validacao'; customer_id_modelo: string; campaign_id_modelo: string; mercado: string | null; orcamento: number | null; itens: Item[] };
type Resultado = { customer_id: string; conta?: string; nome: string; ok: boolean; campaign_id?: string; erro?: string };

async function duplicar(ctx: { origem: string; cookie: string }, corpo: Record<string, unknown>) {
  const r = await fetch(`${ctx.origem}/api/products/duplicar-campanha`, {
    method: 'POST', headers: { 'content-type': 'application/json', cookie: ctx.cookie },
    body: JSON.stringify(corpo), cache: 'no-store', signal: AbortSignal.timeout(90_000),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(String(j?.error || `duplicar-campanha respondeu ${r.status}`));
  return j;
}

const ORIGEM_INTERNA = process.env.APP_INTERNAL_URL || (process.env.NODE_ENV === 'production' ? 'http://127.0.0.1:3100' : 'http://127.0.0.1:3000');

export async function POST(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const body = await request.json().catch(() => ({}));
  const planoId = Number(body.plano_id);
  const index = Number(body.index);
  if (!(planoId > 0) || !(index >= 0)) return NextResponse.json({ error: 'plano_id/index inválido.' }, { status: 400 });

  const linha = (await d1Query('SELECT id, created_at, status, payload, resultado FROM upfiy_agente_planos WHERE id = ?', [planoId]))[0];
  if (!linha) return NextResponse.json({ error: 'Prévia não encontrada.' }, { status: 404 });
  if (!['pendente', 'executando'].includes(String(linha.status))) return NextResponse.json({ error: 'Esta prévia já foi executada (ou expirou). Peça uma nova.' }, { status: 400 });
  const idadeMs = Date.now() - new Date(String(linha.created_at).replace(' ', 'T') + 'Z').getTime();
  if (!(idadeMs >= 0) || idadeMs > MAX_IDADE_MS) {
    await d1Query("UPDATE upfiy_agente_planos SET status = 'expirado' WHERE id = ?", [planoId]);
    return NextResponse.json({ error: 'Prévia expirada (mais de 30 min) — peça uma nova no chat antes de confirmar.' }, { status: 400 });
  }

  let payload: Payload;
  try { payload = JSON.parse(String(linha.payload)); } catch { return NextResponse.json({ error: 'Prévia corrompida.' }, { status: 400 }); }
  const item = payload.itens[index];
  if (!item) return NextResponse.json({ error: 'Esse item não existe neste plano.' }, { status: 400 });
  let resultados: (Resultado | null)[];
  try { resultados = JSON.parse(String(linha.resultado || 'null')) || Array(payload.itens.length).fill(null); } catch { resultados = Array(payload.itens.length).fill(null); }
  if (resultados[index]) return NextResponse.json({ error: 'Esse item já foi processado.' }, { status: 400 });
  await d1Query("UPDATE upfiy_agente_planos SET status = 'executando' WHERE id = ?", [planoId]);

  const ctx = { origem: ORIGEM_INTERNA, cookie: request.headers.get('cookie') || '' };
  const ehTeste = payload.modo !== 'padrao';
  let resultado: Resultado;
  try {
    if (await contaEstaSuspensa(item.customer_id)) {
      resultado = { customer_id: item.customer_id, nome: item.nome, ok: false, erro: 'conta ficou suspensa desde a prévia' };
    } else {
      const corpoBase = {
        product: payload.produto, customer_id: payload.customer_id_modelo, campaign_id: payload.campaign_id_modelo,
        para_customer_id: item.customer_id, nome: item.nome, videos: item.criativos,
        ...(ehTeste ? { modo: 'teste' } : {}), ...(payload.mercado ? { mercado: payload.mercado } : {}),
        ...(payload.orcamento ? { orcamento: payload.orcamento } : {}), ...(item.url_final ? { url_final: item.url_final } : {}),
        // Logo e título variados por padrão nessa conta nova (pedido do dono, 18/10) — mercado já reescreve o texto, então não acumula.
        logo_ia: true, variar_textos: !payload.mercado,
      };
      const validado = await duplicar(ctx, { ...corpoBase, validar: true });
      if (!validado?.ok || !validado?.nadaCriado) {
        resultado = { customer_id: item.customer_id, nome: item.nome, ok: false, erro: 'o Google não validou esta campanha (ou já existe uma com esse nome).' };
      } else {
        const criado = await duplicar(ctx, corpoBase); // ativar não vai: nasce PAUSADA, revisar antes de ativar
        resultado = { customer_id: item.customer_id, conta: criado?.conta, nome: item.nome, ok: true, campaign_id: criado?.campaignId };
      }
    }
  } catch (e) {
    resultado = { customer_id: item.customer_id, nome: item.nome, ok: false, erro: e instanceof Error ? e.message.slice(0, 200) : String(e) };
  }

  resultados[index] = resultado;
  const finalizado = resultados.every((r) => r !== null);
  await d1Query("UPDATE upfiy_agente_planos SET status = ?, resultado = ? WHERE id = ?", [finalizado ? 'executado' : 'executando', JSON.stringify(resultados), planoId]);
  return NextResponse.json({ ok: true, plano_id: planoId, index, total_itens: payload.itens.length, finalizado, resultado });
}
