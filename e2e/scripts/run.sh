#!/usr/bin/env bash
# up -> playwright test -> down (sempre derruba a pilha no final)
set -uo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
trap 'bash scripts/stack.sh down' EXIT
# Builds sempre atualizados (um build antigo da API dava 500 falso nos pedidos). SKIP_BUILD=1 pula.
if [ -z "${SKIP_BUILD:-}" ]; then
  echo "Atualizando os builds (shared, api, web)..."
  (cd .. && npm run build:shared >/dev/null && npm run build -w @credenciador/api >/dev/null && npm run build -w @credenciador/web >/dev/null) || exit 1
fi
bash scripts/stack.sh up || exit 1
mkdir -p .tmp
npx playwright test "$@"
