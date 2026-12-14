# Instalação completa do TrueTrack

Guia do zero, na ordem. Cada etapa termina com **Conferir**: só siga quando ela passar.
Atalho: abra o Claude Code nesta pasta e digite `/instalar` — ele te guia etapa por etapa.

Como conseguir cada chave e API (onde clicar, o que copiar, o que fazer se travar): veja [APIS.md](APIS.md).

Use estes nomes no guia (troque pelo seu domínio):
- Painel: `painel.SEUDOMINIO.com`
- Rastreio: `track.SEUDOMINIO.com`

---

## Etapa 0 — Programas no computador
- **Node.js 20 ou mais novo**: https://nodejs.org (versão LTS).
- **Git**: https://git-scm.com.
- **Claude Code** (opcional, para ser guiado): https://claude.com/claude-code.

**Conferir:** `node -v` mostra `v20` ou maior, e `git --version` responde.

## Etapa 1 — Baixar o projeto
```bash
git clone https://github.com/smallfiver/truetrack.git
cd truetrack
npm install
cp .env.example .env.local
```
**Conferir:** existe a pasta `node_modules` e o arquivo `.env.local`.

## Etapa 2 — Domínio na Cloudflare
1. Crie conta grátis em https://dash.cloudflare.com.
2. *Add a domain* → digite seu domínio → plano Free.
3. Troque os **nameservers** no registrador (Hostinger, Registro.br, GoDaddy) pelos 2 que a Cloudflare mostrar.
4. Espere o status ficar **Active** (de minutos a algumas horas).

**Conferir:** o domínio aparece como *Active* no painel da Cloudflare.

## Etapa 3 — Chaves da Cloudflare
1. **Account ID**: na página inicial da conta, menu da direita (ou na URL `dash.cloudflare.com/<ACCOUNT_ID>`).
2. **API Token**: *My Profile → API Tokens → Create Token → Custom token*, com as permissões:
   - Account → **D1** → Edit
   - Account → **Workers Scripts** → Edit
   - Zone → **Workers Routes** → Edit (zona: seu domínio)
   - Zone → **DNS** → Edit (zona: seu domínio)
3. Cole no `.env.local`:
   ```
   CLOUDFLARE_ACCOUNT_ID=...
   CLOUDFLARE_API_TOKEN=...
   CLOUDFLARE_D1_DATABASE_NAME=truetrack
   ```
   O `CLOUDFLARE_D1_DATABASE_ID` você preenche na Etapa 6 (o setup cria o banco e mostra o ID).

**Conferir:** o token aparece como *Active* em API Tokens.

## Etapa 4 — Robô do Google (Tag Manager + GA4)
1. Entre em https://console.cloud.google.com → **Criar projeto** (ex.: `truetrack`).
2. *APIs e serviços → Biblioteca* → ative:
   - **Tag Manager API**
   - **Google Analytics Admin API**
   - **Google Analytics Data API**
   - **Google Ads API** (usada na Etapa 7)
3. *IAM e administrador → Contas de serviço → Criar conta de serviço* (nome `truetrack-robo`). Não precisa dar papel.
4. Abra a conta criada → *Chaves → Adicionar chave → JSON*. Baixa um arquivo.
5. Salve esse arquivo como `vps-tracking-agent/tracking-agent/service-account.json`.
6. Anote o e-mail do robô (termina em `@...iam.gserviceaccount.com`).

**Conferir:** o arquivo existe e tem `"type": "service_account"`.

## Etapa 5 — Tag Manager e GA4
**Tag Manager**
1. https://tagmanager.google.com → *Criar conta* (contêiner Web com qualquer nome; o setup cria o dele).
2. *Administrador → Gerenciamento de usuários (da conta)* → adicionar o **e-mail do robô** com permissão **Publicar** (conta: Usuário; contêineres: Publicar).
3. Anote o **ID da conta**: o número depois de `/accounts/` na URL.

**GA4**
1. https://analytics.google.com → *Administrador → Criar → Propriedade* → depois *Fluxo de dados → Web* com `https://painel.SEUDOMINIO.com`.
2. Anote o **ID da métrica** (`G-XXXXXXX`).
3. *Administrador → Gerenciamento de acesso à propriedade* → adicionar o **e-mail do robô** como **Editor**.

**Conferir:** o e-mail do robô aparece na lista de usuários do GTM e do GA4.

## Etapa 6 — Rastreio (Worker + banco + GTM + GA4)
1. Crie `vps-tracking-agent/tracking-agent/.env` com:
   ```
   CLOUDFLARE_ACCOUNT_ID=...
   CLOUDFLARE_API_TOKEN=...
   CLOUDFLARE_D1_DATABASE_NAME=truetrack
   WORKER_NAME=truetrack-tracking
   TRACKING_DOMAIN=track.SEUDOMINIO.com
   CHECKOUT_DOMAINS=pay.kirvano.com,checkout.seucheckout.com
   GTM_ACCOUNT_ID=...
   GTM_CONTAINER_NAME=truetrack
   GA4_MEASUREMENT_ID=G-XXXXXXX
   GOOGLE_APPLICATION_CREDENTIALS=./service-account.json
   ```
2. Rode:
   ```bash
   cd vps-tracking-agent/tracking-agent
   npm install
   node setup.mjs
   ```
3. No fim ele mostra o **ID do banco D1**, o **segredo do GA4** e o **ID do contêiner GTM** (`GTM-XXXX`). Copie para o `.env.local` da raiz:
   ```
   CLOUDFLARE_D1_DATABASE_ID=...
   GA4_MEASUREMENT_ID=G-XXXXXXX
   GA4_API_SECRET=...
   GTM_ACCOUNT_ID=...
   TRACKING_WORKER_URL=https://track.SEUDOMINIO.com
   NEXT_PUBLIC_TRACKING_WORKER_URL=https://track.SEUDOMINIO.com
   TRACKING_DOMAIN=track.SEUDOMINIO.com
   ```
4. Para o painel ler o GA4, converta o JSON do robô em base64 e cole em `GA4_SERVICE_ACCOUNT_B64`:
   - Windows (PowerShell): `[Convert]::ToBase64String([IO.File]::ReadAllBytes("vps-tracking-agent\tracking-agent\service-account.json"))`
   - Mac/Linux: `base64 -w0 vps-tracking-agent/tracking-agent/service-account.json`

**Conferir:** o setup termina com *Setup concluido* e `https://track.SEUDOMINIO.com/health` responde.
Se mudar só domínio de checkout ou produto depois: `node scripts/deploy-worker.mjs`.

## Etapa 7 — Google Ads API
1. **MCC**: se não tiver, crie em https://ads.google.com/home/tools/manager-accounts e vincule suas contas a ela.
2. **Developer token**: na MCC, *Ferramentas → Configuração → Central de API*. Preencha o formulário e aceite os termos.
   - Ele nasce como **Test** e só funciona em contas de teste. Peça **Basic Access** no mesmo lugar, respondendo que é para gestão das próprias contas e relatórios. A aprovação leva de 1 a 5 dias úteis.
3. **Tela de consentimento OAuth** (Google Cloud, mesmo projeto da Etapa 4): *APIs e serviços → Tela de consentimento OAuth* → tipo **Externo** → nome do app, seu e-mail → adicione seu e-mail em **Usuários de teste** → depois clique em **Publicar app** (senão o login expira em 7 dias).
4. **Credencial OAuth**: *APIs e serviços → Credenciais → Criar credenciais → ID do cliente OAuth → Aplicativo da Web*. Em **URIs de redirecionamento autorizados** coloque:
   - `http://localhost:3000/api/auth/google/callback`
   - `https://painel.SEUDOMINIO.com/api/auth/google/callback`
5. No `.env.local`:
   ```
   GOOGLE_ADS_DEVELOPER_TOKEN=...
   GOOGLE_ADS_LOGIN_CUSTOMER_ID=1234567890   # ID da MCC, só números
   GOOGLE_ADS_CLIENT_ID=...apps.googleusercontent.com
   GOOGLE_ADS_CLIENT_SECRET=...
   GOOGLE_CLIENT_ID=(o mesmo client id)
   GOOGLE_CLIENT_SECRET=(o mesmo secret)
   GOOGLE_REDIRECT_URI=https://painel.SEUDOMINIO.com/api/auth/google/callback
   NEXT_PUBLIC_GOOGLE_REDIRECT_URI=https://painel.SEUDOMINIO.com/api/auth/google/callback
   ```

**Conferir:** o developer token aparece na Central de API (Test ou Basic).

## Etapa 8 — Opcionais
**TikTok Ads**: https://business-api.tiktok.com/portal → *My Apps → Create App*. Redirect: `https://painel.SEUDOMINIO.com/api/auth/tiktok/callback`. Permissões de Ad Account e Reporting. Preencha `TIKTOK_APP_ID`, `TIKTOK_APP_SECRET`, `TIKTOK_REDIRECT_URI`. A aprovação do app leva alguns dias.

**Meta**: https://developers.facebook.com → *Criar app → Empresa*. Produto *Login do Facebook*, redirect `https://painel.SEUDOMINIO.com/api/auth/meta/callback`. Preencha `META_APP_ID`, `META_APP_SECRET`, `META_REDIRECT_URI`. Pixel: `META_PIXEL_ID` + `META_ACCESS_TOKEN` (Gerenciador de Eventos → Configurações → API de Conversões → Gerar token).

**IA do painel**: https://console.anthropic.com → API Keys → `ANTHROPIC_API_KEY`.

**Notificações no celular**: `npx web-push generate-vapid-keys` → `NEXT_PUBLIC_VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`.

**Rate limit**: https://upstash.com → Redis grátis → `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN`.

## Etapa 9 — Segredos do app
No `.env.local`:
```
NEXT_PUBLIC_APP_URL=https://painel.SEUDOMINIO.com
SESSION_SECRET=   # gere com: node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
NEXTAUTH_SECRET=  # outro, gerado do mesmo jeito
TRACKING_WORKER_TASK_TOKEN=  # outro
```

## Etapa 10 — Testar no computador
```bash
npm run dev
```
Abra http://localhost:3000 → **Criar conta** (o primeiro usuário entra livre; depois o cadastro fecha sozinho).

**Conferir:** você entra no dashboard sem erro de "D1 não configurado".

## Etapa 11 — Publicar o painel
**Vercel (mais fácil)**
1. Suba o projeto num repositório seu no GitHub (privado).
2. https://vercel.com → *Add New → Project* → importe o repositório.
3. *Environment Variables*: cole **todas** as linhas do `.env.local`.
4. *Deploy*. Depois, em *Settings → Domains*, adicione `painel.SEUDOMINIO.com` e crie o CNAME que a Vercel pedir (na Cloudflare, com a nuvem **cinza**/DNS only).

**VPS (alternativa)**: edite `HOST` em `deploy/deploy-vps.sh` e rode `bash deploy/deploy-vps.sh` (usa `deploy/upfiy.service` + Caddy para HTTPS).

**Conferir:** `https://painel.SEUDOMINIO.com` abre a tela de login.

## Etapa 12 — Ligar no painel
1. **Integrações → Google Ads → Conectar**: entre com a conta Google que tem acesso à MCC e clique em *Atualizar contas*.
2. **Produtos → Novo produto**: nome igual ao da plataforma de pagamento, código do checkout e domínios das páginas.
3. Copie a **URL de webhook** do produto (`https://track.SEUDOMINIO.com/webhook/<plataforma>/...`) e cole na plataforma de pagamento (Kirvano, PerfectPay, Hotmart, Kiwify, Cakto...), marcando todos os eventos de venda.
4. Nas páginas de venda, instale o contêiner GTM criado na Etapa 6 (`GTM-XXXX`), no `<head>`.
5. Nos anúncios, use o modelo de UTM que o painel mostra em *Integrações → UTMs*.

## Etapa 13 — Teste final
Faça uma compra de teste (ou use o "enviar teste" da plataforma). Em até 1 minuto ela deve aparecer no dashboard com produto, valor e UTM.

---

### Erros comuns
| Erro | Causa | Conserto |
|---|---|---|
| `D1 não configurado` | falta `CLOUDFLARE_*` no `.env.local`/Vercel | preencha as 3 variáveis e reinicie |
| `redirect_uri_mismatch` | URI no Google Cloud diferente da do `.env` | copie a mesma URI nos dois lugares, igual letra por letra |
| `DEVELOPER_TOKEN_NOT_APPROVED` | token ainda em nível Test | espere o Basic Access |
| `Credenciais do Google nao encontradas` | `service-account.json` fora do lugar | salve em `vps-tracking-agent/tracking-agent/` |
| GTM `403` | robô sem permissão Publicar | Etapa 5 |
| Venda não aparece | webhook errado ou produto sem o código do checkout | confira a URL e o código no produto |
