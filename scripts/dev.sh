#!/usr/bin/env bash
# Ambiente de desenvolvimento: banco em Docker, migrations, bootstrap/seed, API (watch) e Vite.
# Idempotente: reaproveita o contêiner credenciador-dev-db se já existir.
#   ./scripts/dev.sh            sobe tudo (Ctrl+C encerra API e Vite; o banco continua)
#   ./scripts/dev.sh --setup    só prepara (banco, .env, migrations, bootstrap, seed), sem iniciar servidores
# Portas: PostgreSQL 127.0.0.1:5433, API 3333, PWA 5173.
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

DB=credenciador-dev-db
PG_IMAGE=${POSTGRES_IMAGE:-postgres:18.6-alpine}
say() { printf '\033[1m[dev]\033[0m %s\n' "$*"; }

# Garante um contêiner: existe+parado -> start; não existe -> run; rodando -> nada.
ensure_container() {
  local name=$1; shift
  if [ -n "$(docker ps -q -f "name=^${name}$")" ]; then say "$name já está rodando"
  elif [ -n "$(docker ps -aq -f "name=^${name}$")" ]; then say "iniciando $name"; docker start "$name" >/dev/null
  else say "criando $name"; docker run -d --name "$name" --restart unless-stopped "$@" >/dev/null; fi
}

ensure_container "$DB" -p 127.0.0.1:5433:5432 \
  -e POSTGRES_USER=credenciador -e POSTGRES_PASSWORD=credenciador -e POSTGRES_DB=credenciador \
  -v credenciador-dev-db-data:/var/lib/postgresql "$PG_IMAGE"

say "aguardando o PostgreSQL"
for _ in $(seq 1 60); do
  docker exec "$DB" pg_isready -h 127.0.0.1 -U credenciador -d credenciador >/dev/null 2>&1 && break
  sleep 1
done
docker exec "$DB" pg_isready -h 127.0.0.1 -U credenciador -d credenciador >/dev/null

# .env da API: criado a partir do exemplo só se não existir (nunca sobrescreve o seu).
if [ ! -f apps/api/.env ]; then
  if [ -f apps/api/.env.example ]; then cp apps/api/.env.example apps/api/.env; say "apps/api/.env criado a partir do exemplo"
  else say "ATENÇÃO: apps/api/.env não existe e não há apps/api/.env.example; crie-o (veja .env.example na raiz)"; fi
fi

if [ ! -d node_modules ]; then say "instalando dependências"; ./scripts/npm-install.sh; fi

say "compilando o pacote compartilhado"
npm run build:shared >/dev/null

# Estes comandos leem apps/api/.env (loadEnvFile) e usam o banco de desenvolvimento.
say "aplicando migrations"
set -a; [ -f apps/api/.env ] && . apps/api/.env; set +a
npm run db:migrate:deploy -w @credenciador/api
say "bootstrap (evento padrão e administrador) e seed de demonstração"
# O CLI roda a partir de dist/ (só compila se ainda não existir; `npm run dev:api` mantém o dist atualizado).
[ -f apps/api/dist/cli/bootstrap.js ] || npm run build -w @credenciador/api >/dev/null
npm run bootstrap -w @credenciador/api
npm run seed:demo -w @credenciador/api

if [ "${1:-}" = "--setup" ]; then say "preparado. Rode ./scripts/dev.sh para iniciar API e PWA."; exit 0; fi

say "API em http://127.0.0.1:3333 e PWA em http://127.0.0.1:5173"
trap 'kill 0 2>/dev/null || true' INT TERM
npm run dev:api &
npm run dev:web &
wait
