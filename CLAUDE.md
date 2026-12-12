# Credenciador — guia de trabalho

PWA de credenciamento e validação de ingressos para eventos. Monorepo npm workspaces (ESM, TypeScript 6):

| Pacote | O que é |
|---|---|
| `packages/shared` (`@credenciador/shared`) | **Contrato**: schemas Zod 4, tipos, enums, CPF/CNPJ, formato do QR. Fonte única para API e PWA. |
| `apps/api` (`@credenciador/api`) | NestJS 12 + Prisma 7 + PostgreSQL 18. Rotas em `/api/v1`. |
| `apps/web` (`@credenciador/web`) | React 19 + Vite 8 + Tailwind 4, PWA. |
| `e2e` | Playwright (Chrome do sistema). |

## Leia antes de alterar

- `docs/01-arquitetura.md` — convenções do backend (§4) e do frontend (§5), variáveis (§6).
- `docs/04-regras-e-fluxos.md` — regras de negócio, RBAC, motor de validação, importação. **A §8 (ajustes da revisão) prevalece sobre o restante.**
- `docs/06-integracao-eduzz.md` — origem Eduzz, QR externo, identificadores (relatório oficial em `docs/anexos/`).
- `docs/05-seguranca-lgpd.md` — sessão/CSRF, limites, auditoria.
- `docs/02-design-system.md` — tokens e componentes (toda tela usa só o design system).
- `docs/03-modelo-de-dados.md` + `apps/api/prisma/schema.prisma` — banco.
- `packages/shared/src/contracts/*.ts` — rotas (no comentário de cabeçalho), requisições e respostas.

## Regras

1. **Contrato primeiro.** Rotas, corpos e respostas são exatamente os de `packages/shared`. O contrato e o
   `schema.prisma` pertencem à coordenação: se faltar campo/rota, implemente o possível e relate em
   "PENDÊNCIAS DE CONTRATO" no seu relatório final — não altere esses arquivos por conta própria.
2. **Dono de arquivo.** Altere apenas os diretórios que lhe foram atribuídos. Precisa de algo em código de
   outro dono? Relate; não edite.
3. **Idioma.** Identificadores em inglês; textos de interface, mensagens de erro e comentários em pt-BR.
4. **Segurança não é opcional:** toda rota autenticada declara `@Roles(...)`; a API nunca devolve o documento
   completo (use `maskDocument` → `documentMasked`); toda resposta passa pelo schema de saída; eventos
   relevantes vão para `AuditService`; nada de segredo, token, senha, código ou conteúdo de QR em log.
5. **Nada simulado.** Sem dados fictícios fixos no lugar do backend, sem botão sem ação, sem validação de
   ingresso decidida no cliente.
6. **Testes junto com o código.** Cada módulo/tela entrega seus testes e eles passam antes de você encerrar.
7. **Sem commits, sem documentos de planejamento.** Não crie arquivos `.md` novos (exceto se pedido).
8. **Economia de tokens** (o usuário tem cota limitada): leia só o necessário (use grep/trechos em vez de arquivos inteiros quando possível), não repita execuções completas de testes sem necessidade, relatórios finais curtos.

## Comandos

```bash
./scripts/npm-install.sh [<pacote> -w <workspace>]   # NUNCA rode "npm install" direto (lockfile único, vários agentes)
./scripts/heavy.sh <comando>                         # prefixe tsc, vitest, vite build, playwright, docker build
npm run build:shared                                 # após mudar packages/shared (a API consome dist/)
./scripts/heavy.sh npm run typecheck -w @credenciador/api
./scripts/heavy.sh npm test -w @credenciador/api -- <caminho-do-teste>
./scripts/heavy.sh npm run typecheck -w @credenciador/web
./scripts/heavy.sh npm test -w @credenciador/web -- <caminho-do-teste>
./scripts/compose.sh <args>                          # docker compose (a máquina não tem o plugin)
./scripts/progresso.sh log "<rótulo>" "<mensagem>"   # registre marcos curtos em pt-BR (o usuário acompanha)
```

## Ambiente de desenvolvimento

- `./scripts/dev.sh` sobe o PostgreSQL de desenvolvimento (container `credenciador-dev-db`), aplica migrations, bootstrap e seed, e roda API (watch, porta 3333) + PWA (Vite, 5173).
- Para testes, use portas altas aleatórias e encerre o que iniciar; não derrube os servidores de desenvolvimento.
- **Modo rede (padrão):** o Vite ouve em `0.0.0.0` (outros aparelhos da rede abrem `http://<ip-da-máquina>:5173`) e, fora de produção, a API aceita login vindo de IPs privados (10/8, 172.16/12, 192.168/16) e nomes `.local` na mesma porta. Câmera, instalação e push exigem HTTPS: pela rede local não funcionam. Para restringir à máquina: `WEB_DEV_HOST=127.0.0.1`.
- **Modo celular:** `npm run dev:celular` serve o build empacotado em `http://<ip-da-máquina>:4173` (rápido no celular), reconstruído a cada alteração; usa a API de desenvolvimento (3333).
- Particularidades da máquina local (portas ocupadas por outros projetos etc.) ficam em `CLAUDE.local.md`, fora do git.
