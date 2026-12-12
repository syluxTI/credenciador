# Credenciador

PWA de **credenciamento e validação de ingressos** para eventos: a equipe importa a lista de compradores, o
cliente acessa seu ingresso digital (QR Code) e a credenciadora valida a entrada na portaria, com bloqueio de
duplicidade, trilha de auditoria e conformidade com a LGPD (documento sempre mascarado).

## Perfis

| Perfil            | O que faz                                                                                     |
| ----------------- | --------------------------------------------------------------------------------------------- |
| **Administrador** | Painel, usuários da equipe, clientes, importação de planilhas, ingressos, eventos, auditoria. |
| **Credenciadora** | Valida ingressos na portaria (câmera/QR ou busca manual) e consulta o histórico.              |
| **Cliente**       | Primeiro acesso por CPF/CNPJ + dado da compra, vê e apresenta seu ingresso (QR).              |

## Arquitetura

```
 Navegador (PWA React 19)
        │ HTTPS
        ▼
 ┌─────────────┐   /api/*    ┌──────────────┐        ┌──────────────────┐
 │ web (Caddy) │────────────▶│ api (NestJS) │───────▶│ PostgreSQL 18    │
 │ SPA + proxy │ rede interna│ Prisma + Zod │        └──────────────────┘
 └─────────────┘             └──────┬───────┘
   mesma origem: sem CORS
```

Monorepo npm workspaces: `packages/shared` (contratos Zod: fonte única para API e PWA), `apps/api`, `apps/web`.

## Início rápido (Docker)

Requer Docker. **Não precisa de arquivo `.env`.**

```bash
docker compose up --build
# máquina sem o plugin Compose:  ./scripts/compose.sh up --build
```

Quando tudo estiver saudável (a primeira vez leva alguns minutos de build):

| O quê                      | Onde                  |
| -------------------------- | --------------------- |
| Aplicação (PWA)            | http://127.0.0.1:8090 |

Credenciais **apenas de desenvolvimento** (dados de demonstração ligados por padrão):

- Administrador inicial: `admin@credenciador.local` / `Portaria#Local2026!` (troca de senha obrigatória no primeiro login).
- Contas de demonstração (equipe e clientes, `*@demo.credenciador.local`): senha `Demo@12345`
  (`credenciador1@`, `credenciador2@` e `admin.demo@demo.credenciador.local`).
- Para parar: `docker compose down` (mantém o banco) ou `docker compose down -v` (apaga o banco).
- Portas e senhas locais se trocam por variáveis (`WEB_PORT`, `SEED_DEMO=false`...): veja `.env.example`.
  As portas padrão (8090/8026) não colidem com o ambiente de desenvolvimento (5173/3333/5433/8025).

## Desenvolvimento

```bash
./scripts/dev.sh            # banco (Docker), migrations, bootstrap/seed, API em watch + Vite
./scripts/dev.sh --setup    # só prepara o ambiente, sem iniciar os servidores
```

PWA em http://127.0.0.1:5173 (repassa `/api` para a API em `:3333`) e, em **modo rede** (padrão), também em
`http://<ip-da-máquina>:5173` para celulares e outros aparelhos da rede local (câmera, instalação e push exigem HTTPS,
então para testar leitura de QR no celular use a produção; para restringir à máquina: `WEB_DEV_HOST=127.0.0.1`). Para testar no celular
com carregamento rápido, use `npm run dev:celular` (build empacotado em `http://<ip-da-máquina>:4173`, reconstruído a cada alteração),
PostgreSQL em `127.0.0.1:5433`. O script é idempotente e reaproveita o contêiner `credenciador-dev-db`. A configuração da API fica em `apps/api/.env` (modelo: `apps/api/.env.example`).

| Comando                                                 | Para quê                                                                        |
| ------------------------------------------------------- | ------------------------------------------------------------------------------- |
| `./scripts/npm-install.sh`                              | instalar dependências (lockfile único; não use `npm install` direto)            |
| `npm run build:shared`                                  | recompilar os contratos após mexer em `packages/shared`                         |
| `npm run dev:api` / `npm run dev:web`                   | API (watch) / Vite                                                              |
| `npm run typecheck` · `npm run lint` · `npm run format` | qualidade                                                                       |
| `npm test`                                              | testes de todos os pacotes (API usa banco PostgreSQL real, isolado por arquivo) |
| `npm test -w @credenciador/api -- <caminho>`            | testes de um arquivo/módulo                                                     |
| `npm run db:migrate:dev -w @credenciador/api`           | criar migration (só em desenvolvimento)                                         |

Em máquinas com pouca memória, prefixe comandos pesados com `./scripts/heavy.sh`.

## Estrutura

```
apps/api/        NestJS 12 + Prisma 7 (módulos em src/modules, núcleo em src/core, CLI em src/cli)
apps/web/        React 19 + Vite + Tailwind 4 (design-system, features, app; Caddyfile e Dockerfile)
packages/shared/ contratos Zod, enums, CPF/CNPJ, formato do QR
docs/            documentação (abaixo)
scripts/         dev.sh, compose.sh, heavy.sh, npm-install.sh
.railway/        infraestrutura como código do Railway
docker-compose.yml  stack completa local
```

## Produção

Deploy no Railway sem alterar código: **[docs/07-deploy.md](docs/07-deploy.md)** (projeto, Postgres, serviços,
variáveis, segredos, primeiro acesso, backups, rollback, checklist e solução de problemas).
Produção exige segredos fortes e HTTPS; o sistema não envia e-mail; a API recusa subir com valores de desenvolvimento.

## Documentação

- [00 Especificação](docs/00-especificacao.md) · [01 Arquitetura](docs/01-arquitetura.md) · [02 Design system](docs/02-design-system.md)
- [03 Modelo de dados](docs/03-modelo-de-dados.md) · [04 Regras e fluxos](docs/04-regras-e-fluxos.md)
- [05 Segurança e LGPD](docs/05-seguranca-lgpd.md) · [06 Integração Eduzz](docs/06-integracao-eduzz.md) · [07 Deploy](docs/07-deploy.md)
- Guia para quem desenvolve: [CLAUDE.md](CLAUDE.md)

## Testes de ponta a ponta

Suíte Playwright (`e2e/`) que prova os 10 cenários críticos da especificação (§12) contra API, PWA e PostgreSQL reais,
usando o Google Chrome do sistema (câmera falsa com vídeo Y4M gerado na hora) em viewport 390x844.

```bash
./scripts/heavy.sh npm run build      # a pilha E2E usa apps/api/dist e apps/web/dist
./scripts/heavy.sh npm run e2e        # sobe a pilha isolada, roda os testes e derruba tudo
```

A pilha usa o banco `credenciador_e2e` (recriado a cada execução e apagado no fim), API em `127.0.0.1:39331` e PWA em
`127.0.0.1:49173`; não toca nas portas 5173/3333 nem no banco `credenciador`.
Relatório em `e2e/playwright-report/` e capturas em `e2e/screenshots/`. `npm test` da raiz não executa o E2E.

**Auditoria de layout mobile** (sem rolagem lateral em nenhuma tela, 4 larguras de celular), com o ambiente de
desenvolvimento e os dados de demonstração no ar:

```bash
DEMO_PASS=<SEED_DEMO_PASSWORD de apps/api/.env> npm run auditar:rolagem -w @credenciador/e2e
```

