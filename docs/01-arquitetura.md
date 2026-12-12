# 01 · Arquitetura e decisões técnicas

Documentos irmãos: [00 especificação](00-especificacao.md) · [02 design system](02-design-system.md) ·
[03 modelo de dados](03-modelo-de-dados.md) · [04 regras e fluxos](04-regras-e-fluxos.md) ·
[05 segurança e LGPD](05-seguranca-lgpd.md) · [06 integração Eduzz](06-integracao-eduzz.md) ·
[07 deploy](07-deploy.md)

## 1. Visão geral

```mermaid
flowchart LR
  subgraph Navegador["Navegador / PWA instalada"]
    SPA["React SPA + Service Worker"]
  end
  subgraph Web["Contêiner web (Caddy)"]
    Static["arquivos estáticos da PWA"]
    Proxy["reverse proxy /api/*"]
  end
  subgraph Api["Contêiner api (NestJS)"]
    Mods["módulos: auth · users · customers · events · tickets · validations · imports · dashboard · audit · profile"]
  end
  DB[("PostgreSQL 18")]
  SPA -- "HTTPS, mesma origem" --> Web
  Proxy -- "rede privada" --> Api
  Api --> DB
  Api --> Mail
```

- **Uma origem só.** O navegador fala apenas com o contêiner web; `/api/*` é repassado à API. Assim o
  cookie de sessão é sempre *first-party* (`SameSite=Strict`), não há CORS em produção e o *service
  worker* tem um escopo único. (Entre subdomínios `*.up.railway.app` o Safari trataria o cookie da
  API como de terceiros e o bloquearia.)
- **Dois Dockerfiles** (`apps/api`, `apps/web`) + PostgreSQL. Local: `docker compose up --build`
  (db, api, web). Railway: serviços `web` (público), `api` (rede privada) e PostgreSQL gerenciado.
- **Sem estado em memória que importe:** sessões, bloqueios e progresso de importação ficam no
  PostgreSQL — a API pode reiniciar ou ter mais de uma réplica.

## 2. Stack (versões comprovadas em provas práticas, nov/2026)

| Camada | Escolha |
|---|---|
| Runtime | Node.js 24 LTS · npm workspaces · **ESM** em todo o monorepo |
| Linguagem | TypeScript **6.0.x** (a 7.x nativa ainda não expõe a API usada por ESLint tipado e pelo plugin do Swagger) |
| API | **NestJS 12** (Express 5) · `nestjs-zod` 5 + **Zod 4.6** · `@nestjs/swagger` 12 · `@nestjs/throttler` 6 · `nestjs-pino` |
| Banco | **PostgreSQL 18** (mesma versão do *template* do Railway) · **Prisma 7.10** (`prisma-client` + `@prisma/adapter-pg`) |
| Segurança | Argon2id · `helmet` · sessão em cookie + CSRF |
| Planilhas | leitor XLSX escolhido por manutenção/segurança + `csv-parse` 7 (detalhe em `apps/api/src/modules/imports`) |
| PWA | **React 19** · **Vite 8** · **Tailwind CSS 4** · React Router 8 · TanStack Query 5 · React Hook Form + Zod |
| Componentes | Radix UI (primitivos acessíveis) + design system próprio (`cva`, `tailwind-merge`) · `lucide-react` · `sonner` · `motion` · `recharts` 3 |
| QR | geração: `qrcode.react` (SVG) · leitura: `BarcodeDetector` nativo quando existe + `barcode-detector`/`zxing-wasm` auto-hospedado |
| PWA infra | `vite-plugin-pwa` 2 (Workbox) · `@vite-pwa/assets-generator` |
| Testes | Vitest 5 (API com SWC + PostgreSQL real; web com Testing Library + MSW) · Playwright (Chrome do sistema) |
| Web server | Caddy 2 |

### Por que NestJS (e não Express puro)

A especificação pede módulos por responsabilidade, RBAC no backend, validação de toda entrada,
tratamento centralizado de erros e OpenAPI. No NestJS isso é estrutura, não convenção: módulos com
injeção de dependência, *guards* globais (autenticação → CSRF → troca de senha obrigatória →
perfil), *pipes* de validação, filtros de exceção, interceptadores de serialização e geração de
Swagger a partir dos mesmos *schemas*. Em Express cada um desses itens seria código próprio a manter
e a auditar. O custo (mais cerimônia, decorators) é pequeno diante de ~55 rotas e 10 módulos.

### Por que Zod (e não class-validator)

Os mesmos *schemas* validam o formulário (React Hook Form) e a requisição (NestJS), geram os tipos
dos dois lados e a documentação OpenAPI. Uma única fonte de verdade: `packages/shared`.

### Por que sessão em cookie (e não JWT)

Ver [05 §2](05-seguranca-lgpd.md): revogação imediata, nenhuma credencial acessível a JavaScript e
nenhuma renovação de token que possa deslogar o credenciador no meio da fila.

## 3. Estrutura de diretórios

```text
credenciador/
├── apps/
│   ├── api/                      # NestJS
│   │   ├── prisma/               # schema.prisma, migrations/, seed.ts
│   │   ├── src/
│   │   │   ├── main.ts · app.module.ts · bootstrap.ts   (bootstrap.ts é reutilizado pelos testes)
│   │   │   ├── config/           # variáveis de ambiente validadas por Zod
│   │   │   ├── common/           # decorators, guards, filtros, pipes, erros, paginação, utilidades
│   │   │   ├── infra/            # prisma/, mail/, logger/, rate-limit/, crypto/
│   │   │   ├── modules/          # um diretório por módulo (controller, service, dto, *.spec.ts)
│   │   │   │   ├── auth/ · profile/ · users/ · customers/ · events/ · tickets/ · validations/
│   │   │   │   ├── imports/ · dashboard/ · audit/ · health/ · integrations/eduzz/
│   │   │   └── cli/              # bootstrap (admin + evento inicial), seed de demonstração, retenção
│   │   ├── test/                 # utilidades de teste (banco isolado, fábricas, cliente HTTP autenticado)
│   │   └── Dockerfile
│   └── web/                      # React PWA
│       ├── public/               # logo.svg, ícones gerados
│       ├── src/
│       │   ├── main.tsx · app/   # provedores, roteador, layouts por perfil
│       │   ├── styles/           # tokens.css (design tokens), base.css
│       │   ├── design-system/    # componentes reutilizáveis (única fonte de estilo)
│       │   ├── lib/              # cliente HTTP, query keys, formatadores, hooks de plataforma
│       │   ├── features/         # auth · customer · validation · credentialer · admin/* · profile · pwa · legal
│       │   └── test/             # setup, MSW, utilidades
│       ├── Caddyfile · Dockerfile
├── packages/
│   └── shared/                   # contrato: schemas Zod, tipos, enums, CPF/CNPJ, formato do QR
├── e2e/                          # Playwright (cenários críticos, câmera simulada)
├── docs/                         # este diretório
├── scripts/                      # compose.sh, heavy.sh, npm-install.sh, acompanhar.sh, progresso.sh
├── docker-compose.yml · .env.example
```

## 4. Convenções do backend

- **Prefixo e versão:** todas as rotas em `/api/v1`. Swagger em `/api/docs` (`SWAGGER_ENABLED`).
- **Guardas globais, nesta ordem:** limite de taxa → `SessionGuard` (exige sessão, salvo `@Public()`)
  → `CsrfGuard` (métodos não seguros) → `PasswordChangeGuard` (senha temporária só acessa a troca)
  → `RolesGuard` (`@Roles(...)` obrigatório em toda rota autenticada; teste varre os controladores).
- **Entrada e saída:** DTOs criados dos *schemas* de `@credenciador/shared` (`createZodDto`); toda
  resposta passa pelo *schema* de saída (o que não está no contrato não sai — proteção contra
  vazamento de campo). Datas saem em ISO 8601 UTC.
- **Erros:** `AppException(code, status, message, extras?)` → filtro global → corpo `ApiErrorBody`.
  Nunca *stack trace* em produção.
- **Auditoria:** `AuditService.record({ action, outcome, actor, entity, metadata })` — chamado pelos
  serviços nos pontos listados em [05 §7](05-seguranca-lgpd.md).
- **Documento do cliente:** a API nunca devolve `document`; sempre `documentMasked` (`maskDocument`).
- **Evento em operação:** `EventsService.resolve(eventId?)` devolve o evento pedido ou o padrão.
- **Banco:** `PrismaService` (adaptador `pg`); SQL bruto só com *tagged templates*; transações
  explícitas no motor de validação, no primeiro acesso e nos lotes de importação.
- **Testes:** `*.spec.ts` unitários ao lado do código; `*.int-spec.ts` de integração contra
  PostgreSQL real (um *schema* isolado por arquivo de teste).

## 5. Convenções do frontend

- **Rotas por perfil com carregamento sob demanda:** `/entrar`, `/primeiro-acesso`, `/recuperar-senha` (informativa), `/termos`, `/privacidade`, `/instalar` (públicas) · `/admin/*` · `/credenciador/*`
  · `/cliente/*`. `/` redireciona conforme o perfil. Um guarda de rota por área; o backend é quem autoriza de fato.
- **Dados:** TanStack Query com um cliente HTTP único (`lib/api`) que envia o cookie, o cabeçalho
  CSRF e converte erros em `ApiError` tipado; 401 global derruba a sessão local e leva ao login.
- **Formulários:** React Hook Form + `zodResolver` com os *schemas* de `@credenciador/shared`.
- **Estilo:** só componentes de `design-system/` e tokens de `styles/tokens.css`.
- **PWA:** *app shell* em pré-cache; `/api/*` nunca é cacheado pelo *service worker*; atualização por
  aviso ("Nova versão disponível"); o ingresso do próprio cliente é persistido localmente só para exibição.
- **Sem conexão:** faixa de aviso global; o leitor bloqueia a validação.

## 6. Ambientes e configuração

| Variável | Onde | Para quê |
|---|---|---|
| `APP_ENV` | api | `local` ou `production` — em `production` a API recusa segredos fracos, cookie inseguro e `APP_URL` sem https |
| `PORT`, `HOST` | api, web | porta/endereço de escuta (Railway injeta `PORT`) |
| `DATABASE_URL` | api | PostgreSQL |
| `APP_URL` | api | origem pública da PWA (checagem de `Origin`) |
| `TRUST_PROXY` | api | quantos *proxies* confiáveis há à frente (IP real para limites e auditoria) |
| `APP_SECRET` | api | chave-mestra (≥ 32 caracteres) de onde derivam CSRF e os hashes de identificadores |
| `QR_TOKEN_SECRET` | api | chave dos QR Codes — **trocar invalida todos os ingressos digitais emitidos** |
| `COOKIE_SECURE` | api | `true` em produção (HTTPS); `false` só no ambiente local HTTP |
| `FIRST_ACCESS_DOC_MAX_PER_HOUR`, `FIRST_ACCESS_DOC_BLOCK_MINUTES`, `FIRST_ACCESS_CUSTOMER_MAX_PER_DAY`, `FIRST_ACCESS_IP_MAX_FAILURES_PER_HOUR`, `FIRST_ACCESS_IP_BLOCK_MINUTES`, `FIRST_ACCESS_COMPLETE_TTL_MINUTES` | api | limites e prazo do primeiro acesso (padrões: 5/h + 1 h, 10/24 h, 60/h + 1 h, token de 15 min) |
| `ADMIN_EMAIL`, `ADMIN_NAME`, `ADMIN_INITIAL_PASSWORD` | api | administrador inicial (criado uma vez; troca de senha obrigatória) |
| `EVENT_NAME`, `EVENT_SLUG`, `EVENT_TIMEZONE` | api | evento padrão criado no primeiro *boot* |
| `SEED_DEMO` | api | `true` cria dados de demonstração (apenas ambiente local) |
| `FIRST_ACCESS_NO_PROOF_POLICY` | api | `DENY` (padrão) ou `ALLOW` (aceita só o documento quando o cadastro não tem e-mail, telefone nem pedido; risco documentado em docs/04 §2.1) |
| `SUPPORT_CONTACT`, `APP_NAME`, `TERMS_VERSION` | api | textos exibidos na PWA |
| `UAZAPI_URL`, `UAZAPI_TOKEN` | api | opcionais: conexão uazapi de reserva (a salva em Configurações tem prioridade) |
| `WHATSAPP_SEND_INTERVAL_MIN_MS`, `WHATSAPP_SEND_INTERVAL_MAX_MS` | api | pausa aleatória entre mensagens do lote de acessos (padrão 5000 e 12000 ms; 0 nos testes) |
| `SWAGGER_ENABLED`, `LOG_LEVEL` | api | diagnóstico |
| `API_UPSTREAM` | web | endereço da API para o *proxy* do Caddy |

`docker-compose.yml` funciona sem `.env` (valores locais embutidos); produção usa só variáveis do
ambiente. Nenhum segredo no código.

Portas locais padrão (todas configuráveis): PWA `8090` (Compose) / `5173` (dev), API `3333`,
PostgreSQL `5433`.

## 7. Estratégia de testes

| Nível | Ferramenta | O que cobre |
|---|---|---|
| Unitário | Vitest | CPF/CNPJ, QR, derivação de token, analisador de importação, políticas de senha, guardas |
| Integração (API) | Vitest + supertest + PostgreSQL real | autenticação, RBAC rota a rota, primeiro acesso, importação, validação única, **concorrência**, idempotência |
| Componentes (web) | Vitest + Testing Library + MSW | formulários, fluxos de autenticação, navegação por perfil, fluxo de credenciamento |
| Ponta a ponta | Playwright + Chrome | os 10 cenários críticos da especificação, com leitura de QR por câmera simulada |

## 8. Registro de decisões

| # | Decisão | Motivo |
|---|---|---|
| D1 | Monorepo npm workspaces com contrato compartilhado em Zod | uma fonte de verdade para validação, tipos e OpenAPI |
| D2 | NestJS 12 em ESM | modularidade/guardas/OpenAPI nativos; ESM é o padrão atual do framework |
| D3 | TypeScript 6.0.x | 7.x ainda sem API para ferramentas |
| D4 | Mesma origem via *proxy* do Caddy | cookies *first-party*, sem CORS, PWA com escopo único |
| D5 | Sessão no servidor (token opaco em cookie) + CSRF | revogação imediata e robustez na porta |
| D6 | Primeiro acesso = CPF/CNPJ + dado da compra (e-mail, telefone ou nº do pedido); sem envio de e-mail; recuperação de senha só pelo administrador | impede tomada de ingresso, não revela se um CPF/CNPJ está na base e dispensa provedor de e-mail |
| D7 | QR nativo `CRD1:` + token HMAC de 160 bits; banco só com *hash* | imprevisível, sem dado pessoal, reexibível sem guardar o token |
| D8 | Validação única = `UPDATE` condicional + índice único parcial + idempotência por `requestId` | correção sob concorrência e sob rede instável |
| D9 | Tabelas de validação e auditoria *append-only* por *trigger* | histórico imutável garantido pelo banco |
| D10 | Importação em área de preparo com análise antes da gravação | prévia fiel, relatório de erros, nada gravado sem confirmação |
| D11 | QR externo (Eduzz) nunca é presumido válido; exige correspondência exata e, por padrão, conferência humana | formato do QR da Eduzz não é documentado publicamente |
| D12 | Identificadores em inglês no código; interface em pt-BR | consistente com as entidades e rotas da especificação |
| D13 | Sem validação offline | exigência da especificação; evita duplicidade |
| D14 | Sem estorno de validação na v1 | mantém a invariante simples e auditável |
| D15 | Contadores de força bruta no PostgreSQL | valem entre réplicas e reinícios, sem Redis |
