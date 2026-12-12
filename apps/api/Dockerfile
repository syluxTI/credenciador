#
# Imagem da API (NestJS) em monorepo npm workspaces. O CONTEXTO do build é a RAIZ do repositório:
#   docker build -f apps/api/Dockerfile -t credenciador-api:dev .
# (compatível com o builder clássico: sem recursos exclusivos do BuildKit, pois esta máquina não tem buildx.)
#
# Estágios: deps (tudo, camada cacheada pelo lockfile) -> build (shared + prisma generate + nest build)
#           prod-deps (só produção, enxugado) -> runtime (usuário não-root, HEALTHCHECK).
ARG NODE_IMAGE=node:24-alpine

FROM ${NODE_IMAGE} AS base
WORKDIR /app
ENV NPM_CONFIG_UPDATE_NOTIFIER=false \
    NPM_CONFIG_FUND=false \
    NPM_CONFIG_AUDIT=false

# ---------- deps: dependências (dev + prod) da API e do shared ----------
# Só os manifestos entram nesta camada: ela é reaproveitada enquanto package*.json não mudarem.
# (apps/web entra só como manifesto, para o lockfile do monorepo continuar consistente.)
FROM base AS deps
COPY package.json package-lock.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
RUN npm ci --ignore-scripts --workspace @credenciador/api --workspace @credenciador/shared --include-workspace-root

# ---------- build ----------
FROM deps AS build
COPY tsconfig.base.json ./
COPY packages/shared packages/shared
COPY apps/api apps/api
# `prebuild` da API roda `prisma generate` (não precisa de banco nem de DATABASE_URL).
RUN npm run build -w @credenciador/shared && npm run build -w @credenciador/api

# ---------- prod-deps: somente dependências de produção ----------
FROM base AS prod-deps
COPY package.json package-lock.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
# O postinstall de @prisma/engines baixa o schema engine desta plataforma (musl/glibc), necessário para
# `prisma migrate deploy` em runtime.
RUN npm ci --omit=dev --workspace @credenciador/api --workspace @credenciador/shared
COPY apps/api/docker/prune-node-modules.sh /usr/local/bin/prune-node-modules.sh
RUN prune-node-modules.sh /app/node_modules \
 && ls /app/node_modules/@prisma/engines/ | grep -q '^schema-engine-' \
 && du -sh /app/node_modules

# ---------- runtime ----------
FROM ${NODE_IMAGE} AS runtime
ENV NODE_ENV=production \
    HOST=:: \
    PORT=3333 \
    CHECKPOINT_DISABLE=1 \
    PRISMA_HIDE_UPDATE_MESSAGE=1
WORKDIR /app

COPY --from=prod-deps /app/node_modules ./node_modules
COPY --from=prod-deps /app/package.json ./package.json
# Pacote compartilhado: node_modules/@credenciador/shared é um symlink para ../../packages/shared (só dist + manifesto).
COPY --from=build /app/packages/shared/package.json ./packages/shared/package.json
COPY --from=build /app/packages/shared/dist ./packages/shared/dist
COPY --from=build /app/apps/api/package.json ./apps/api/package.json
COPY --from=build /app/apps/api/dist ./apps/api/dist
# Necessário para `prisma migrate deploy` (start:prod) dentro da imagem final.
COPY apps/api/prisma.config.ts ./apps/api/prisma.config.ts
COPY apps/api/prisma ./apps/api/prisma

# Falha o BUILD se, com o node_modules enxugado, o CLI do Prisma ou os módulos nativos/gerados não carregarem.
RUN cd apps/api \
 && node ../../node_modules/prisma/build/index.js validate \
 && node --input-type=module -e "await import('./dist/generated/prisma/client.js'); await import('@credenciador/shared'); await import('@node-rs/argon2'); console.log('smoke ok')"

USER node
WORKDIR /app/apps/api
EXPOSE 3333

# Sem curl/wget: usa o próprio Node.
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 3333) + '/api/v1/health').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"

# start:prod = prisma migrate deploy && bootstrap (idempotente) && node dist/main.js
CMD ["npm", "run", "start:prod"]
