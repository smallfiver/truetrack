// Um clique no ícone: abre direto a autorização do Google Ads (Worker do rastreamento). O Worker descobre as contas do login e grava
// no painel sozinho. Sem popup, sem token, sem escolher produto: produto e gestor se ligam depois, no painel.
// connect-new = projeto OAuth antigo (MCP ads), VERIFICADO pelo Google em 08/10/2026: é o padrão para conectar contas.
// connect-new2 = segundo projeto (upfiy-ads-2), não verificado; as contas já conectadas por ele continuam funcionando.
const CONECTAR = 'https://track.seudominio.com/oauth/google/connect-new';
const RETORNO = 'https://track.seudominio.com/oauth/google/callback';

chrome.action.onClicked.addListener(() => {
  chrome.action.setBadgeText({ text: '' });
  chrome.tabs.create({ url: CONECTAR });
});

// Quando o Worker mostra a página de resultado, lê o texto e avisa no ícone: ✔ conectou, ! deu erro.
chrome.tabs.onUpdated.addListener(async (tabId, info, aba) => {
  if (info.status !== 'complete' || !aba.url || !aba.url.startsWith(RETORNO)) return;
  try {
    const [{ result: texto }] = await chrome.scripting.executeScript({ target: { tabId }, func: () => document.body?.innerText || '' });
    const ok = /conectad/i.test(texto) && !/n(ã|a)o consegui|erro|falta configurar|expirad|cancelad/i.test(texto.slice(0, 120));
    chrome.action.setBadgeBackgroundColor({ color: ok ? '#22c55e' : '#ef4444' });
    chrome.action.setBadgeText({ text: ok ? '✔' : '!' });
  } catch {
    chrome.action.setBadgeBackgroundColor({ color: '#eab308' });
    chrome.action.setBadgeText({ text: '?' });
  }
});
