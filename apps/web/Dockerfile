# syntax=docker/dockerfile:1
# Contexto de build = RAIZ do monorepo:  docker build -f apps/web/Dockerfile -t credenciador-web:dev .

# --- Estágio 1: build do front (shared + Vite) ---------------------------------
FROM node:24-alpine AS build
WORKDIR /repo
# Manifestos primeiro: a camada de dependências só muda quando o lockfile muda.
COPY package.json package-lock.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/web/package.json apps/web/
COPY apps/api/package.json apps/api/
RUN npm ci --ignore-scripts --workspace @credenciador/shared --workspace @credenciador/web --include-workspace-root
COPY tsconfig.base.json ./
COPY packages/shared packages/shared
COPY apps/web apps/web
RUN npm run build -w @credenciador/shared && npm run build -w @credenciador/web

# --- Estágio 2: Caddy servindo o dist + proxy /api -----------------------------
# Versão fixa (a tag :2-alpine se move); 2.11.9 era a :2-alpine em 16/11/2026.
FROM caddy:2.11.9-alpine

COPY apps/web/Caddyfile /etc/caddy/Caddyfile
COPY --from=build /repo/apps/web/dist /srv

# Falha o BUILD se o Caddyfile estiver inválido (usa os valores padrão das variáveis).
RUN caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile

# Como não-root, /data e /config não são graváveis: o estado do Caddy vai para /tmp.
ENV PORT=8080 \
    XDG_DATA_HOME=/tmp/caddy-data \
    XDG_CONFIG_HOME=/tmp/caddy-config
EXPOSE 8080

USER 10001:10001

CMD ["caddy", "run", "--config", "/etc/caddy/Caddyfile", "--adapter", "caddyfile"]
