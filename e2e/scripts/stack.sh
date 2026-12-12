#!/usr/bin/env bash
# Pilha isolada de E2E (nao toca 5173/3333 nem o banco "credenciador").
#   e2e/scripts/stack.sh up     recria o banco credenciador_e2e, migra, faz bootstrap e sobe API (39331) + PWA (49173)
#   e2e/scripts/stack.sh down   encerra os processos e apaga o banco
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
RUN="$ROOT/e2e/.run"
DB=credenciador_e2e
API_PORT=39331
WEB_PORT=49173
PSQL=(docker exec credenciador-dev-db psql -U credenciador -d postgres -v ON_ERROR_STOP=1 -q)

export DATABASE_URL="postgresql://credenciador:credenciador@127.0.0.1:5433/$DB"

parar() {
  for nome in api web; do
    if [ -f "$RUN/$nome.pid" ]; then
      kill "$(cat "$RUN/$nome.pid")" 2>/dev/null || true
      rm -f "$RUN/$nome.pid"
    fi
  done
  # garante que nada ficou nas portas do E2E (so as nossas)
  for p in $API_PORT $WEB_PORT; do fuser -k "$p/tcp" >/dev/null 2>&1 || true; done
}

apagar_banco() { "${PSQL[@]}" -c "DROP DATABASE IF EXISTS $DB WITH (FORCE)" >/dev/null; }

aguardar() { # url
  for _ in $(seq 1 60); do curl -fs -o /dev/null "$1" && return 0; sleep 1; done
  echo "tempo esgotado aguardando $1" >&2; return 1
}

case "${1:-}" in
  up)
    mkdir -p "$RUN"; parar; apagar_banco
    "${PSQL[@]}" -c "CREATE DATABASE $DB" >/dev/null
    [ -f "$ROOT/apps/api/dist/main.js" ] && [ -f "$ROOT/apps/web/dist/index.html" ] || {
      echo "faltam builds: rode ./scripts/heavy.sh npm run build" >&2; exit 1; }
    ( cd "$ROOT/apps/api" && npx prisma migrate deploy >"$RUN/migrate.log" 2>&1 )
    # cwd fora de apps/api: o .env de desenvolvimento NAO e carregado
    cd "$ROOT/e2e"
    export APP_ENV=local NODE_ENV=development HOST=127.0.0.1 PORT=$API_PORT
    export APP_URL="http://127.0.0.1:$WEB_PORT" COOKIE_SECURE=false
    export ADMIN_EMAIL=admin-e2e@mirante.local ADMIN_NAME="Admin E2E" ADMIN_INITIAL_PASSWORD='Senha-Forte-7391!'
    export ADMIN_CPF=52998224725 ADMIN_WHATSAPP=5511999990001
    export EVENT_NAME="Evento E2E" EVENT_SLUG=evento-e2e EVENT_TIMEZONE=America/Sao_Paulo
    export SEED_DEMO=false SWAGGER_ENABLED=false LOG_LEVEL=warn
    export THROTTLE_ANON_PER_MINUTE=100000 THROTTLE_USER_PER_MINUTE=100000 THROTTLE_IP_CEILING_PER_MINUTE=1000000
    export LOGIN_IP_MAX_FAILURES=100000 LOGIN_GLOBAL_MAX_FAILURES=100000 VALIDATION_MAX_PER_MINUTE=100000
    export INVITE_IP_MAX_PER_HOUR=100000 INVITE_TOKEN_MAX_PER_HOUR=1000
    # chaves VAPID descartáveis: o convite de notificações só aparece com o Push configurado no servidor
    eval "$(cd "$ROOT" && node -e "const k=require('web-push').generateVAPIDKeys();console.log('export VAPID_PUBLIC_KEY='+k.publicKey+' VAPID_PRIVATE_KEY='+k.privateKey)")"
    export VAPID_SUBJECT=mailto:e2e@mirante.local
    node "$ROOT/apps/api/dist/cli/bootstrap.js" >"$RUN/bootstrap.log" 2>&1
    nohup node "$ROOT/apps/api/dist/main.js" >"$RUN/api.log" 2>&1 </dev/null & echo $! >"$RUN/api.pid"
    ( cd "$ROOT/apps/web" && API_PROXY_TARGET="http://127.0.0.1:$API_PORT" \
      nohup npx vite preview --host 127.0.0.1 --port $WEB_PORT --strictPort >"$RUN/web.log" 2>&1 </dev/null & echo $! >"$RUN/web.pid" )
    aguardar "http://127.0.0.1:$API_PORT/api/v1/health"
    aguardar "http://127.0.0.1:$WEB_PORT/"
    echo "pilha E2E no ar: API $API_PORT, PWA $WEB_PORT, banco $DB"
    ;;
  down)
    parar; apagar_banco; rm -rf "$RUN"
    echo "pilha E2E encerrada"
    ;;
  *) echo "uso: stack.sh up|down" >&2; exit 2 ;;
esac
