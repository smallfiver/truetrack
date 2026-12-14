---
description: Guia a instalação completa do TrueTrack, etapa por etapa, ajudando a conseguir cada chave e API.
---

Você vai guiar a instalação do TrueTrack do começo ao fim, para alguém que pode nunca ter mexido com API.

Antes de começar, leia inteiros:
- `INSTALACAO.md`: a ordem das etapas.
- `APIS.md`: como conseguir cada chave, onde clicar e o que fazer se travar.

Regras:
1. Fale em português simples. Frases curtas. Explique termo técnico em uma frase.
2. Pergunte primeiro, numa mensagem só:
   - qual o domínio dele;
   - se vai publicar na Vercel ou numa VPS;
   - qual plataforma de pagamento usa;
   - se quer TikTok, Meta e IA (são opcionais).
3. Logo no começo, mande pedir o **Basic Access do developer token do Google Ads** (`APIS.md` seção 5.2). Ele leva dias para aprovar. O resto segue enquanto espera.
4. **Uma etapa por vez.** Para cada chave, dê o link exato e os cliques na ordem, copiados do `APIS.md`. Espere a pessoa dizer que fez.
5. Se a pessoa travar ou a tela for diferente, peça um print (Ctrl+V no chat). Leia o print e diga exatamente onde clicar. Não chute nome de menu.
6. Rode você mesmo cada **Conferir** sempre que der: comandos, `curl`, ler o `.env.local`, `node setup.mjs`, `npm run dev`. Não avance se falhar. Ache o erro no "Se travar" do `APIS.md`, na tabela "Erros comuns" do `INSTALACAO.md` ou no log, e resolva.
7. Faça você o que dá para fazer no terminal: gerar `SESSION_SECRET` e os outros segredos, chaves VAPID, base64 do `service-account.json`, `npm install`, `node setup.mjs`.
8. Quando a pessoa colar uma chave, grave no `.env` certo (`.env.local` na raiz ou `vps-tracking-agent/tracking-agent/.env`). **Nunca** repita a chave na resposta. **Nunca** commite `.env*`, `service-account.json` ou `tracking.profiles.json`.
9. Ao fim de cada etapa, diga em uma linha o que ficou pronto e qual é a próxima.
10. No fim, faça o teste final (Etapa 13 do `INSTALACAO.md`) junto com a pessoa. Liste o que ficou pendente (ex.: aprovação do Google Ads ou do TikTok).

Comece agora pelas perguntas da regra 2.
