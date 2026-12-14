# TrueTrack

Painel de rastreio de vendas e gestão de tráfego. Ele junta as vendas dos checkouts (via webhook) com o gasto das contas de anúncio (Google Ads, TikTok, Meta) e mostra o lucro por produto, conta, campanha e criativo.

## O que você precisa ter (tudo no seu nome)

| Item | Para quê | Obrigatório? |
|---|---|---|
| Node.js 20+ e Git | rodar e publicar | sim |
| Conta Cloudflare (grátis) | banco D1 + Worker de rastreio | sim |
| Vercel ou uma VPS | hospedar o painel | sim |
| Domínio próprio | painel (`painel.`) e rastreio (`track.`) | sim |
| MCC do Google Ads + developer token | ler e mexer nas contas Google | para Google Ads |
| Projeto no Google Cloud (OAuth) | login das contas Google | para Google Ads |
| App TikTok for Business | contas TikTok | opcional |
| App Meta for Developers | contas/pixel Meta | opcional |
| Chave da Anthropic | agente de IA do painel | opcional |

## Passo a passo

> **Ordem da instalação: [`INSTALACAO.md`](INSTALACAO.md). Como conseguir cada chave e API: [`APIS.md`](APIS.md).** Com o Claude Code aberto nesta pasta, digite `/instalar` para ser guiado etapa por etapa.

Resumo:

1. **Clonar e instalar**
   ```bash
   git clone <url-deste-repo> truetrack && cd truetrack
   npm install
   cp .env.example .env.local
   ```
2. **Banco (Cloudflare D1)**
   - No painel da Cloudflare: *Storage & Databases → D1 → Create*. Anote o ID e o nome.
   - Crie um token em *My Profile → API Tokens* com **D1: Edit** e **Workers Scripts: Edit**.
   - Preencha `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_D1_DATABASE_ID` e `CLOUDFLARE_D1_DATABASE_NAME`.
3. **Worker de rastreio** (cria as tabelas e publica o Worker que recebe os webhooks)
   ```bash
   cd vps-tracking-agent/tracking-agent
   npm install
   node setup.mjs          # completo: Worker + banco (+ GTM/GA4 se configurado)
   node scripts/deploy-worker.mjs   # depois, só para republicar o Worker
   ```
   - Aponte `track.seudominio.com` para o Worker (*Workers → seu worker → Domains*).
4. **Google Ads**
   - Na MCC: *Ferramentas → Central de API* → peça o **developer token** (nível Basic para produção).
   - No Google Cloud: crie um OAuth Client tipo *Aplicativo da Web*, ative a **Google Ads API** e cadastre o redirect `https://painel.seudominio.com/api/auth/google/callback`.
   - Preencha `GOOGLE_ADS_*` e `GOOGLE_*`.
5. **Segredos do app**: gere `SESSION_SECRET` e `NEXTAUTH_SECRET` com `openssl rand -hex 32`.
6. **Rodar local**: `npm run dev` → http://localhost:3000. Crie seu usuário e depois coloque `ALLOW_REGISTRATION=false`.
7. **Publicar**
   - **Vercel**: importe o repo, cole as variáveis do `.env.local` em *Settings → Environment Variables* e faça o deploy.
   - **VPS**: ajuste `HOST` em `deploy/deploy-vps.sh` e rode `bash deploy/deploy-vps.sh` (usa `deploy/upfiy.service` + Caddy).
8. **Conectar no painel**
   - *Integrações*: conecte as contas Google/TikTok/Meta.
   - *Produtos*: cadastre cada produto com o código do checkout e os domínios das páginas.
   - Copie a **URL de webhook** que o painel mostra e cole na sua plataforma de pagamento (Kirvano, PerfectPay, Hotmart etc.).
9. **Teste**: faça uma venda de teste e confira se ela aparece no dashboard com UTM e produto certos.

## Observações

- O painel é para **uma operação**: todo usuário logado vê todos os dados. Não crie login para terceiros.
- Nunca commite `.env.local`, `tracking.profiles.json` ou `service-account.json` (já estão no `.gitignore`).
- Scripts de teste ficam em `scripts/teste-*.ts` (`npx tsx scripts/<arquivo>`).
