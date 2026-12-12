#!/usr/bin/env bash
# Modo celular: o PWA EMPACOTADO (como em produção: poucos arquivos, minificado) servido para a rede local,
# reconstruído sozinho a cada alteração do código. Carrega muito mais rápido no celular que o modo de
# desenvolvimento do Vite (que entrega centenas de módulos soltos).
#
#   ./scripts/celular.sh            # http://<ip-da-máquina>:4173 (porta: WEB_MOBILE_PORT)
#
# Usa a API de desenvolvimento em 127.0.0.1:3333 (suba antes com ./scripts/dev.sh ou npm run dev:api).
# Câmera, instalação do app e push exigem HTTPS: pela rede local (http) não funcionam.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PORT="${WEB_MOBILE_PORT:-4173}"
cd "$ROOT"

npm run build:shared >/dev/null
echo "Gerando o build inicial do PWA..."
npm exec -w @credenciador/web -- vite build --logLevel warn

# Reconstrói a cada alteração (em segundo plano) e encerra junto com este script.
npm exec -w @credenciador/web -- vite build --watch --logLevel warn &
BUILD_PID=$!
trap 'kill "$BUILD_PID" 2>/dev/null || true' EXIT INT TERM

IP="$(hostname -I 2>/dev/null | awk '{print $1}')"
echo "Modo celular no ar: http://${IP:-<ip-da-máquina>}:${PORT} (reconstrói a cada alteração)"
npm exec -w @credenciador/web -- vite preview --host 0.0.0.0 --port "$PORT" --strictPort
