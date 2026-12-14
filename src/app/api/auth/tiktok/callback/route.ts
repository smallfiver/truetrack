import { NextRequest } from 'next/server';
import { findUserById } from '@/lib/session';
import { etiquetarProduto, produtoDoState, salvarContasDoToken, trocarCodigo, verificarState } from '@/lib/tiktok-ads-d1';
import { paginaTikTok } from '@/lib/tiktok-pagina';

// Retorno do OAuth do TikTok (é o "Advertiser redirect URL" do app). O TikTok devolve ?auth_code=…&state=….
// Identidade: o state assinado gerado em /api/auth/tiktok (vale 30 min). Sem state válido, nada é salvo.
// Mostra a página de resultado (mesmo visual da do Google), com o link de volta no próprio endereço do painel.
export async function GET(request: NextRequest) {
  const { searchParams, origin } = new URL(request.url);
  const code = searchParams.get('auth_code') ?? searchParams.get('code');
  const state = searchParams.get('state');
  const integracoes = `${origin}/dashboard/integrations`;

  if (!code) {
    return paginaTikTok({ ok: false, titulo: 'Conexão não concluída', mensagem: 'O TikTok não devolveu a autorização. Clique em Conectar TikTok de novo.', voltar: integracoes });
  }

  let userId: string | null = null;
  try {
    userId = verificarState(state);
  } catch {
    userId = null;
  }
  if (!userId || !(await findUserById(userId).catch(() => null))) {
    return paginaTikTok({
      ok: false, titulo: 'Link expirado',
      mensagem: 'Este link de conexão venceu (vale 30 minutos) ou não é deste painel. Entre no TrueTrack e clique em Conectar TikTok de novo.',
      voltar: integracoes,
    });
  }

  const produto = produtoDoState(state);
  const voltar = produto ? `${origin}/dashboard/products/${encodeURIComponent(produto)}/integracoes?aba=anuncios` : integracoes;
  try {
    const { token, advertiserIds } = await trocarCodigo(code);
    const result = await salvarContasDoToken(token, advertiserIds);
    if (!result.saved.length) {
      return paginaTikTok({ ok: false, titulo: 'Nenhuma conta autorizada', mensagem: 'Na tela do TikTok, marque pelo menos uma conta de anúncio e autorize de novo.', voltar });
    }
    if (produto) for (const c of result.saved) await etiquetarProduto(c.id, produto, true);
    return paginaTikTok({ ok: true, titulo: 'Conta conectada', voltar, extra: { contas: result.saved, produto } });
  } catch (err) {
    console.error('[TikTok OAuth Callback]', err);
    const msg = err instanceof Error ? err.message : 'Erro desconhecido.';
    return paginaTikTok({ ok: false, titulo: 'Não consegui conectar', mensagem: `O TikTok respondeu: ${msg} O código vale poucos minutos: se demorou, conecte de novo.`, voltar });
  }
}
