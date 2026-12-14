---
description: Guia a instalação completa do TrueTrack, etapa por etapa, conferindo cada uma.
---

Você vai guiar a instalação do TrueTrack seguindo `INSTALACAO.md`, do começo ao fim.

Regras:
1. Leia `INSTALACAO.md` inteiro antes de começar.
2. Pergunte primeiro: qual o domínio, se vai publicar na Vercel ou numa VPS, e quais opcionais quer (TikTok, Meta, IA).
3. **Uma etapa por vez.** Explique em linguagem simples o que fazer, com o link exato e onde clicar. Espere a pessoa dizer que fez.
4. Rode você mesmo a parte **Conferir** sempre que der (comandos, `curl`, ler o `.env.local`, rodar `node setup.mjs`, `npm run dev`). Não avance se falhar: ache o erro na tabela "Erros comuns" ou no log e resolva.
5. Quando a pessoa colar uma chave, grave no arquivo `.env` certo. **Nunca** repita a chave na resposta, nunca commite `.env*`, `service-account.json` ou `tracking.profiles.json`.
6. Preencha o `.env.local` você mesmo com os valores que a pessoa passar e os que o `setup.mjs` imprimir.
7. Ao terminar cada etapa, diga em uma linha o que ficou pronto e qual é a próxima.
8. No fim, faça o teste final (Etapa 13) junto com a pessoa.

Comece agora pela Etapa 0.
