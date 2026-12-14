# Como conseguir cada chave e API, do zero

Este guia mostra, para cada serviço: onde criar a conta, onde clicar, o que copiar, em qual variável colar e o que fazer se travar.
O `INSTALACAO.md` diz **a ordem** da instalação. Este arquivo diz **como conseguir cada chave**.

> **Jeito mais fácil:** abra o Claude Code na pasta do projeto e digite `/instalar`. O Claude te leva por este guia.
> Se travar em qualquer tela, tire um print e cole no chat (Ctrl+V). O Claude lê a tela e diz onde clicar.
> As telas dos sites mudam de vez em quando. Se um menu tiver outro nome, mande o print em vez de adivinhar.

---

## Antes de começar: o que você precisa ter

| Item | Obrigatório? | Custo | Tempo |
|---|---|---|---|
| Computador com Node.js 20+ e Git | Sim | Grátis | 10 min |
| Um domínio próprio (ex.: `seudominio.com`) | Sim | ~R$ 40/ano | 10 min |
| Conta Cloudflare | Sim | Grátis | 5 min |
| Conta Google (Gmail) para o Google Cloud, Tag Manager e GA4 | Sim | Grátis | 5 min |
| Conta de administrador (MCC) do Google Ads | Sim, para puxar gastos | Grátis | 10 min |
| Conta Vercel (ou uma VPS) para publicar o painel | Sim | Grátis | 5 min |
| Conta TikTok Business, app Meta, chave Anthropic | Não | Varia | Varia |

**Esperas que não dependem de você:**
- **Google Ads developer token (Basic):** 1 a 5 dias úteis. Peça primeiro, logo no primeiro dia.
- **App do TikTok:** alguns dias de análise.
- **Mudança de DNS da Cloudflare:** de 5 minutos a 24 horas.

Enquanto o Google Ads não aprova, todo o resto já funciona: rastreio, vendas e lucro. Só os gastos das campanhas ficam de fora.

---

## 1. Cloudflare (banco de dados + rastreio)

### 1.1 Criar a conta e pôr o domínio
1. Entre em https://dash.cloudflare.com/sign-up e crie a conta.
2. Clique em **Add a domain** (ou **Adicionar um domínio**). Digite seu domínio. Escolha o plano **Free**.
3. A Cloudflare mostra **2 nameservers** (ex.: `ana.ns.cloudflare.com`).
4. No site onde você comprou o domínio (Hostinger, Registro.br, GoDaddy...), troque os nameservers pelos 2 da Cloudflare.
5. Espere o domínio aparecer como **Active** na Cloudflare.

**Se travar:** no Registro.br fica em *Domínio → DNS → Alterar servidores DNS*. Na Hostinger fica em *Domínios → seu domínio → DNS / Nameservers → Alterar*.

### 1.2 Account ID → `CLOUDFLARE_ACCOUNT_ID`
- Abra o domínio na Cloudflare. Na coluna da direita, embaixo, aparece **Account ID**. Clique em copiar.
- Outro jeito: é o código longo na URL, `dash.cloudflare.com/ESTE_CODIGO/...`.

### 1.3 Token da API → `CLOUDFLARE_API_TOKEN`
1. Clique no ícone de perfil (canto de cima, direita) → **My Profile** → **API Tokens** → **Create Token**.
2. Desça até **Custom token** → **Get started**.
3. Nome: `truetrack`. Em **Permissions**, adicione 4 linhas (botão **+ Add more**):

   | Tipo | Item | Permissão |
   |---|---|---|
   | Account | D1 | Edit |
   | Account | Workers Scripts | Edit |
   | Zone | Workers Routes | Edit |
   | Zone | DNS | Edit |

4. Em **Zone Resources**: *Include → Specific zone → seu domínio*.
5. **Continue to summary** → **Create Token**. Copie o token **agora**: ele só aparece uma vez.

**Se travar:**
- Erro `Authentication error` (10000) no setup: falta uma das 4 permissões. Edite o token e confira a tabela.
- Perdeu o token: crie outro. Não dá para ver de novo.

### 1.4 Banco D1 → `CLOUDFLARE_D1_DATABASE_ID`
Você **não** cria na mão. O `node setup.mjs` (Etapa 6 do `INSTALACAO.md`) cria o banco e mostra o ID no fim.

---

## 2. Google Cloud (o "robô" do Tag Manager e do GA4)

O painel cria e lê o Tag Manager e o GA4 usando um robô (a "conta de serviço"). Você cria o robô e dá acesso a ele.

### 2.1 Criar o projeto
1. Entre em https://console.cloud.google.com com seu Gmail. Aceite os termos.
2. No topo, clique no seletor de projeto → **Novo projeto** → nome `truetrack` → **Criar**.
3. Confira que o projeto `truetrack` está selecionado no topo.

Não precisa de cartão de crédito para nada deste guia.

### 2.2 Ligar as 4 APIs
Menu ☰ → **APIs e serviços** → **Biblioteca**. Busque cada uma e clique em **Ativar**:
- `Tag Manager API`
- `Google Analytics Admin API`
- `Google Analytics Data API`
- `Google Ads API`

Atalho: cole no navegador `https://console.cloud.google.com/apis/library/tagmanager.googleapis.com` e troque o final por `analyticsadmin.googleapis.com`, `analyticsdata.googleapis.com` e `googleads.googleapis.com`.

### 2.3 Criar o robô e baixar a chave → `service-account.json`
1. Menu ☰ → **IAM e administrador** → **Contas de serviço** → **+ Criar conta de serviço**.
2. Nome: `truetrack-robo` → **Criar e continuar**. Pule o papel → **Concluir**.
3. Clique no robô criado → aba **Chaves** → **Adicionar chave** → **Criar nova chave** → **JSON** → **Criar**. O navegador baixa um arquivo `.json`.
4. Renomeie para `service-account.json` e mova para `vps-tracking-agent/tracking-agent/`.
5. Copie o **e-mail do robô** (termina em `@truetrack-xxxx.iam.gserviceaccount.com`). Você usa no passo 3.

**Se travar:**
- Aparece *"A criação de chaves de conta de serviço está desativada"*: a conta é de empresa (Workspace) com bloqueio. Use um Gmail pessoal, ou peça ao administrador para liberar `iam.disableServiceAccountKeyCreation`.
- **Nunca** mande esse arquivo por WhatsApp nem suba no GitHub. Ele é a senha do robô.

### 2.4 JSON em base64 → `GA4_SERVICE_ACCOUNT_B64`
O Claude faz isso por você. Se for na mão:
- Windows (PowerShell): `[Convert]::ToBase64String([IO.File]::ReadAllBytes("vps-tracking-agent\tracking-agent\service-account.json"))`
- Mac/Linux: `base64 -w0 vps-tracking-agent/tracking-agent/service-account.json`

---

## 3. Google Tag Manager → `GTM_ACCOUNT_ID`
1. Entre em https://tagmanager.google.com com o mesmo Gmail.
2. **Criar conta** → nome da empresa, país → contêiner com qualquer nome, tipo **Web** → **Criar** → aceite os termos.
3. Clique em **Administrador** (topo) → na coluna **Conta**, **Gerenciamento de usuários** → **+** → **Adicionar usuários**.
4. Cole o **e-mail do robô**. Permissão da conta: **Usuário**. Em **Permissões do contêiner**, marque **Publicar** em todos.
5. **Convidar**.
6. O **ID da conta** é o número na URL depois de `/accounts/` (ex.: `.../accounts/6012345678/...` → `6012345678`).

O `setup.mjs` cria o contêiner do TrueTrack sozinho nessa conta.

**Se travar:** erro `403` ou `insufficient permissions` no setup → o robô não está como **Publicar**. Volte ao passo 4.

---

## 4. Google Analytics 4 → `GA4_MEASUREMENT_ID` e `GA4_API_SECRET`
1. Entre em https://analytics.google.com → **Começar a medir** (ou **Administrador → + Criar → Propriedade**).
2. Nome `TrueTrack`, fuso do Brasil, moeda BRL → avance até criar.
3. Plataforma **Web** → URL `https://painel.SEUDOMINIO.com` → **Criar fluxo**.
4. Copie o **ID da métrica** (`G-XXXXXXXXXX`) → `GA4_MEASUREMENT_ID`.
5. **Administrador** → **Gerenciamento de acesso à propriedade** → **+** → **Adicionar usuários** → e-mail do robô → papel **Editor** → **Adicionar**.
6. `GA4_API_SECRET`: o `setup.mjs` cria e mostra no fim. Se quiser criar na mão: *Administrador → Fluxos de dados → seu fluxo → Chaves secretas da API do Measurement Protocol → Criar*.

---

## 5. Google Ads API (para puxar gastos das campanhas)

São 3 coisas: a MCC, o developer token e o login OAuth.

### 5.1 MCC → `GOOGLE_ADS_LOGIN_CUSTOMER_ID`
1. Crie em https://ads.google.com/home/tools/manager-accounts → **Criar uma conta de administrador**.
2. Vincule suas contas de anúncio: na MCC, **Contas → + → Vincular conta existente** → ID da conta → a conta aceita o convite.
3. O ID da MCC aparece no topo (`123-456-7890`). Use **só os números**: `1234567890`.

### 5.2 Developer token → `GOOGLE_ADS_DEVELOPER_TOKEN`
1. Dentro da **MCC** (não numa conta comum): **Ferramentas** (ícone de chave) → **Configuração** → **Central de API**.
   Atalho: https://ads.google.com/aw/apicenter
2. Preencha o formulário (nome, site, e-mail) e aceite os termos. O token aparece na hora, com nível **Conta de teste**.
3. Logo abaixo, clique em **Solicitar acesso básico** (Basic Access). Respostas que costumam ser aprovadas:
   - Uso: *ferramenta interna para gerir as minhas próprias contas e gerar relatórios de gasto e conversão*.
   - Quem usa: *só a minha empresa*.
   - Cria campanhas? *Leitura de relatórios e ajustes nas minhas contas*.
4. Espere o e-mail de aprovação (1 a 5 dias úteis). Confira o e-mail da MCC e o spam.

**Se travar:**
- `DEVELOPER_TOKEN_NOT_APPROVED`: ainda está em Teste. Espere o Basic.
- Pediram mais informações por e-mail: responda curto, dizendo que é para as próprias contas.

### 5.3 Tela de consentimento OAuth
Google Cloud, mesmo projeto `truetrack`: Menu ☰ → **APIs e serviços** → **Tela de consentimento OAuth** (às vezes chamada **Google Auth Platform → Branding**).
1. Tipo de usuário **Externo** → **Criar**.
2. Nome do app `TrueTrack`, seu e-mail de suporte e de contato → salvar e avançar.
3. Escopos: pode pular.
4. **Usuários de teste** → adicione o Gmail que você usa no Google Ads.
5. Volte ao resumo e clique em **Publicar app** → **Confirmar**.
   Sem publicar, o login do Google Ads cai a cada 7 dias.

O aviso *"O Google não verificou este app"* no login é normal. Clique em **Avançado → Ir para TrueTrack**.

### 5.4 Credencial OAuth → `GOOGLE_ADS_CLIENT_ID` e `GOOGLE_ADS_CLIENT_SECRET`
1. **APIs e serviços** → **Credenciais** → **+ Criar credenciais** → **ID do cliente OAuth**.
2. Tipo **Aplicativo da Web**, nome `truetrack-web`.
3. Em **URIs de redirecionamento autorizados**, adicione as 2:
   - `http://localhost:3000/api/auth/google/callback`
   - `https://painel.SEUDOMINIO.com/api/auth/google/callback`
4. **Criar**. Copie o **ID do cliente** e a **Chave secreta do cliente**.
5. Use os mesmos valores em `GOOGLE_CLIENT_ID` e `GOOGLE_CLIENT_SECRET`.

**Se travar:** `redirect_uri_mismatch` → a URL do passo 3 não bate letra por letra com `GOOGLE_REDIRECT_URI` do `.env`. Confira `https`, o subdomínio e se não sobrou `/` no fim.

---

## 6. Vercel (publicar o painel)
1. Crie a conta em https://vercel.com/signup (entre com o GitHub).
2. Suba o projeto para um repositório **privado** no seu GitHub.
3. Na Vercel: **Add New → Project** → importe o repositório → **Deploy**.
4. **Settings → Environment Variables**: cole todas as variáveis do `.env.local` (dá para colar o arquivo inteiro de uma vez no campo).
5. **Settings → Domains** → adicione `painel.SEUDOMINIO.com`. A Vercel mostra um registro **CNAME**.
6. Na Cloudflare → seu domínio → **DNS** → **Add record**: tipo `CNAME`, nome `painel`, destino o que a Vercel mostrou, **proxy desligado** (nuvem cinza).
7. Volte na Vercel → **Deployments** → **Redeploy**.

**Se travar:** domínio com *Invalid Configuration* na Vercel → o CNAME está com a nuvem laranja. Deixe cinza.

---

## 7. Plataformas de pagamento (webhook das vendas)
O painel mostra a URL do webhook de cada produto em **Integrações**. O formato é:
```
https://track.SEUDOMINIO.com/webhook/<plataforma>
```
Plataformas que o rastreio entende: `kirvano`, `perfectpay`, `hotmart`, `kiwify`, `eduzz`, `monetizze`, `braip`, `stripe`, `whop`.

Em cada plataforma, procure **Integrações → Webhook** (ou **Postback**), cole a URL e marque os eventos de **compra aprovada**, **reembolso** e **chargeback**.

- **Stripe:** em https://dashboard.stripe.com/webhooks crie o endpoint. Copie o *Signing secret* (`whsec_...`) → `STRIPE_WEBHOOK_SECRET`. A chave `sk_live_...` vai em `STRIPE_SECRET_KEY`.
- **Whop:** o token do webhook vai em `WHOP_WEBHOOK_TOKEN`.
- Coloque o domínio do checkout em `CHECKOUT_DOMAINS` (ex.: `pay.kirvano.com`) e rode `node scripts/deploy-worker.mjs`.

**Conferir:** faça uma venda de teste (ou use o botão *Enviar teste* da plataforma) e veja a venda aparecer no painel.

---

## 8. Opcionais

### 8.1 TikTok Ads → `TIKTOK_APP_ID`, `TIKTOK_APP_SECRET`, `TIKTOK_REDIRECT_URI`
1. Entre em https://business-api.tiktok.com/portal com a conta do TikTok For Business. Cadastre-se como **desenvolvedor** (pede nome e empresa).
2. **My Apps** → **Create App**.
3. Preencha nome, descrição (*ferramenta interna para relatórios das minhas contas de anúncio*) e:
   - **Advertiser redirect URL:** `https://painel.SEUDOMINIO.com/api/auth/tiktok/callback`
   - **Scope / permissões:** marque *Ad Account Management*, *Ads Management* e *Reporting*.
4. Envie para análise. Aprovado, o app mostra **App ID** e **Secret**.
5. `TIKTOK_REDIRECT_URI` = a mesma URL do passo 3.

**Se travar:** app reprovado → reenvie com descrição mais clara: uso interno, só as próprias contas, só relatórios.

### 8.2 Meta (Facebook) → `META_APP_ID`, `META_APP_SECRET`, `META_REDIRECT_URI`
1. Entre em https://developers.facebook.com → **Meus apps** → **Criar app**.
2. Caso de uso: **Outro** → tipo **Empresa** → nome `TrueTrack` → ligue ao seu Gerenciador de Negócios.
3. No painel do app: **Adicionar produto** → **Login do Facebook** → **Configurar** → **Web**.
4. **Login do Facebook → Configurações** → em **URIs de redirecionamento do OAuth válidos** cole `https://painel.SEUDOMINIO.com/api/auth/meta/callback` → **Salvar**.
5. **Configurações do app → Básico**: copie **ID do app** e **Chave secreta do app**.
6. Adicione o produto **API de Marketing** (para as permissões `ads_read` e `ads_management`).
7. Enquanto o app estiver em **Modo de desenvolvimento**, só quem é administrador do app consegue conectar. Para uso próprio, isso basta.

**Pixel / API de Conversões → `META_PIXEL_ID`, `META_ACCESS_TOKEN`:**
https://business.facebook.com/events_manager → escolha o pixel → **Configurações** → copie o **ID do pixel** → mais abaixo, **API de Conversões → Gerar token de acesso**.

### 8.3 IA do painel → `ANTHROPIC_API_KEY`
https://console.anthropic.com → **Settings → API Keys → Create Key**. Ponha créditos em **Billing** (mínimo US$ 5).

### 8.4 Notificação no celular → `NEXT_PUBLIC_VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`
Rode no terminal: `npx web-push generate-vapid-keys`. Copie a *Public Key* e a *Private Key*. O Claude faz isso por você.

### 8.5 Limite de acessos → `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN`
https://console.upstash.com → **Create Database** (Redis, plano grátis, região São Paulo ou a mais perto) → aba **REST API** → copie a URL e o token.

---

## 9. Segredos que você mesmo gera
Não vêm de nenhum site. O Claude gera para você:
- `SESSION_SECRET`, `NEXTAUTH_SECRET`, `TRACKING_WORKER_TASK_TOKEN`: `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`, uma vez para cada.

---

## Resumo: variável → de onde vem

| Variável | De onde vem | Seção |
|---|---|---|
| `CLOUDFLARE_ACCOUNT_ID` | Cloudflare, coluna direita | 1.2 |
| `CLOUDFLARE_API_TOKEN` | Cloudflare → My Profile → API Tokens | 1.3 |
| `CLOUDFLARE_D1_DATABASE_ID` | Fim do `node setup.mjs` | 1.4 |
| `service-account.json` | Google Cloud → Contas de serviço → Chaves | 2.3 |
| `GA4_SERVICE_ACCOUNT_B64` | O mesmo JSON em base64 | 2.4 |
| `GTM_ACCOUNT_ID` | URL do Tag Manager | 3 |
| `GA4_MEASUREMENT_ID` | GA4 → Fluxo de dados | 4 |
| `GA4_API_SECRET` | Fim do `node setup.mjs` | 4 |
| `GOOGLE_ADS_LOGIN_CUSTOMER_ID` | ID da MCC, só números | 5.1 |
| `GOOGLE_ADS_DEVELOPER_TOKEN` | MCC → Central de API | 5.2 |
| `GOOGLE_ADS_CLIENT_ID` / `_SECRET` | Google Cloud → Credenciais | 5.4 |
| `GOOGLE_CLIENT_ID` / `_SECRET` | Iguais aos de cima | 5.4 |
| `TIKTOK_*` | TikTok Business API → My Apps | 8.1 |
| `META_*` | developers.facebook.com | 8.2 |
| `ANTHROPIC_API_KEY` | console.anthropic.com | 8.3 |
| `VAPID_*` | `npx web-push generate-vapid-keys` | 8.4 |
| `UPSTASH_*` | console.upstash.com | 8.5 |
| `STRIPE_*`, `WHOP_*` | Painel de cada plataforma | 7 |
| `SESSION_SECRET` etc. | Gerado no terminal | 9 |
