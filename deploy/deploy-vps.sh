#!/usr/bin/env bash
# Publica o UPFIY na VPS (mesma VPS do painel de contingência), em /opt/upfiy/app,
# rodando como usuário "upfiy" na porta 127.0.0.1:3100, atrás do Caddy (HTTPS).
#
#   bash deploy/deploy-vps.sh
#
# O .env de produção fica só na VPS (/opt/upfiy/app/.env.production.local) e
# nunca é sobrescrito por este script.
set -euo pipefail

HOST=root@SEU_SERVIDOR
KEY="${VPS_KEY:-$HOME/.ssh/vps_key}"
SSH="ssh -o BatchMode=yes -i $KEY $HOST"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
PKG="$(mktemp -d)/upfiy.tgz"

echo "→ empacotando código (sem node_modules/.next/.env)"
tar -czf "$PKG" -C "$ROOT" \
  --exclude=node_modules --exclude=.next --exclude='.env*' --exclude='*.tsbuildinfo' \
  --exclude='upfiy_*.png' --exclude='chunk*.txt' --exclude='icon_b64.txt' --exclude='inject_b64.js' \
  src public package.json package-lock.json next.config.ts tsconfig.json postcss.config.mjs eslint.config.mjs deploy

echo "→ enviando"
scp -o BatchMode=yes -i "$KEY" "$PKG" "$HOST:/tmp/upfiy.tgz"

echo "→ instalando e compilando na VPS (pode levar alguns minutos)"
$SSH bash -s <<'REMOTE'
set -euo pipefail
cd /opt/upfiy/app
find . -mindepth 1 -maxdepth 1 ! -name node_modules ! -name '.env.production.local' ! -name .next -exec rm -rf {} +
tar -xzf /tmp/upfiy.tgz -C /opt/upfiy/app && rm -f /tmp/upfiy.tgz
chown -R upfiy:upfiy /opt/upfiy/app
sudo -u upfiy env HOME=/opt/upfiy npm ci --no-audit --no-fund --loglevel=error
sudo -u upfiy env HOME=/opt/upfiy NODE_OPTIONS=--max-old-space-size=1536 npm run build
cp deploy/upfiy.service /etc/systemd/system/upfiy.service
systemctl daemon-reload
systemctl enable upfiy >/dev/null 2>&1
systemctl restart upfiy
sleep 4
systemctl is-active upfiy
curl -s -o /dev/null -w "local: %{http_code}\n" http://127.0.0.1:3100/auth/login
REMOTE
echo "✓ publicado"
