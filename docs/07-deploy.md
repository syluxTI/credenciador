# 07 — Deploy no Railway e operação

Guia de publicação em produção (Railway), operação diária e solução de problemas. Para rodar localmente use o
`README.md` (`docker compose up --build`).

## 1. Visão geral

```
Internet ──HTTPS──> serviço web (Caddy, porta 8080, domínio público)
                       ├─ /            PWA estática (cache longo em /assets, index.html sempre revalidado)
                       └─ /api/*  ──rede privada──> serviço api (NestJS, porta 3333, SEM domínio público)
                                                      └──rede privada──> Postgres (PostgreSQL 18 gerenciado)
```

- **Mesma origem**: navegador só fala com o `web`; cookies de sessão ficam `__Host-`/`Secure`/`HttpOnly`, sem CORS.
- A **API não tem domínio público**. Só é alcançável pelo `web` (rede privada `*.railway.internal`).
- Produção e desenvolvimento são ambientes separados: use um **projeto/ambiente Railway próprio** (não reaproveite o
  banco local; `SEED_DEMO` é proibido em produção e a API recusa subir com ele).
- Cada serviço usa o Dockerfile do app (`apps/api/Dockerfile`, `apps/web/Dockerfile`) com **contexto = raiz do
  monorepo**. Nenhum ajuste de código é necessário.

## 2. Configuração como código: `.railway/railway.ts` (e por que não `railway.json`)

O formato `railway.json`/`railway.toml` ("Config as Code") foi **depreciado** pela Railway: projetos novos não o usam
mais e a leitura é encerrada em **01/12/2026**. O formato atual é a _Infrastructure as Code_ (IaC): um único
`.railway/railway.ts` por projeto, que descreve Postgres, `api` e `web` (Dockerfile, healthcheck, pré-deploy,
reinício, _watch patterns_, drenagem e referências entre serviços). Pontos importantes:

- A Railway **não lê** o arquivo no deploy; ele é aplicado pela **CLI**, e deve ser revisado antes:
  ```bash
  npm install -D railway          # SDK do IaC (não vai para a imagem)
  npm i -g @railway/cli           # CLI >= 5.42.1  (ou: npx @railway/cli ...)
  railway login
  railway link                    # escolha o projeto/ambiente de PRODUÇÃO
  railway config plan             # lê o diff; não altera nada
  railway config apply            # aplica após confirmação
  ```
- **Omitir um recurso no arquivo significa apagá-lo.** Em projeto que já tem recursos, rode antes `railway config pull`
  e confirme que `railway config plan` responde "already up to date". Não use `--yes --confirm-destructive` em automação.
- Edite só a constante `REPOSITORIO` (`organização/repositório` do GitHub) e o nome do projeto no `return project(...)`.
- Itens marcados `[SUP]` no arquivo são suposições a confirmar no primeiro `plan` (comando de pré-deploy com `&&`,
  `startCommand`, interpolação de `API_UPSTREAM`). Se o `plan` rejeitar algum, o plano B por serviço é o painel
  (Settings) ou as variáveis `RAILWAY_DOCKERFILE_PATH`, `RAILWAY_HEALTHCHECK_TIMEOUT_SEC`,
  `RAILWAY_DEPLOYMENT_DRAINING_SECONDS` — os valores estão no arquivo.
- O domínio público **não** entra no arquivo (é gerado no painel).

Se preferir não usar IaC, o mesmo resultado é obtido pelo painel, conforme a tabela da §4.

## 3. Passo a passo

### 3.1 Pré-requisitos

- Conta Railway (plano **Hobby** serve) e repositório no GitHub. O sistema **não envia e-mail**: não há provedor de e-mail, SMTP nem domínio de remetente a configurar.
- Node 24 e `openssl`/`node` na sua máquina para gerar segredos.

### 3.2 Criar o projeto e o banco

1. Railway → **New Project** → _Empty Project_ (nome: `credenciador`) → renomeie o ambiente para `production`.
2. **+ New → Database → PostgreSQL**. Deixe o nome `Postgres` (as referências abaixo usam esse nome).
   O template atual usa PostgreSQL 18, com volume e `DATABASE_URL` na rede privada. **Não** ative _Public Access_.
3. Em **Postgres → Backups**, ative backup **diário** (e semanal) — não vêm ligados (§6).

### 3.3 Criar os serviços

Com IaC: `railway link` ao projeto e `railway config apply` (§2) cria `api` e `web`. Pelo painel (alternativa):
**+ New → GitHub Repo** duas vezes (mesmo repositório), nomeando os serviços **`api`** e **`web`** (o nome vira o DNS
`api.railway.internal`), e configure conforme a tabela:

| Configuração                                     | `api`                                                   | `web`                                                   |
| ------------------------------------------------ | ------------------------------------------------------- | ------------------------------------------------------- |
| Root Directory                                   | `/` (raiz)                                              | `/` (raiz)                                              |
| Builder                                          | Dockerfile                                              | Dockerfile                                              |
| Variável `RAILWAY_DOCKERFILE_PATH`               | `/apps/api/Dockerfile`                                  | `/apps/web/Dockerfile`                                  |
| Watch Paths                                      | `/apps/api/**`, `/packages/shared/**`, `/package*.json` | `/apps/web/**`, `/packages/shared/**`, `/package*.json` |
| Pre-deploy command                               | `npm run db:migrate:deploy && npm run bootstrap`        | —                                                       |
| Start command                                    | `node dist/main.js`                                     | (padrão da imagem)                                      |
| Healthcheck path / timeout                       | `/api/v1/health` / 120 s                                | `/healthz` / 60 s                                       |
| Restart policy                                   | On Failure, 10                                          | On Failure, 10                                          |
| Draining (`RAILWAY_DEPLOYMENT_DRAINING_SECONDS`) | 30                                                      | 15                                                      |

> A Railway usa `SIGTERM` com **0 s** de tolerância por padrão: a drenagem acima evita cortar requisições no deploy.

### 3.4 Segredos

Gere **dois valores diferentes**, cada um com 32+ caracteres:

```bash
node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"   # APP_SECRET
node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"   # QR_TOKEN_SECRET
```

- `APP_SECRET` deriva o CSRF e os hashes de identificadores; `QR_TOKEN_SECRET` assina os ingressos.
- **Guarde-os em um cofre de senhas.** Trocar `QR_TOKEN_SECRET` invalida todos os ingressos já emitidos.
- Marque-os como **sealed** (variável selada) no painel depois de salvar.
- Nunca os coloque no repositório, em issues ou no `.railway/railway.ts` (nele só há `preserve()`).

### 3.5 Variáveis

**Serviço `api`** (referências usam a sintaxe `${{ServiçoNome.VARIÁVEL}}`):

| Variável                                                      | Valor                                                     |
| ------------------------------------------------------------- | --------------------------------------------------------- |
| `APP_ENV`                                                     | `production`                                              |
| `NODE_ENV`                                                    | `production`                                              |
| `PORT`                                                        | `3333`                                                    |
| `HOST`                                                        | `::`                                                      |
| `TRUST_PROXY`                                                 | `1`                                                       |
| `DATABASE_URL`                                                | `${{Postgres.DATABASE_URL}}`                              |
| `APP_URL`                                                     | `https://<domínio público do web>` (sem barra final)      |
| `COOKIE_SECURE`                                               | `true`                                                    |
| `APP_SECRET` / `QR_TOKEN_SECRET`                              | os valores gerados em 3.4                                 |
| `ADMIN_EMAIL`, `ADMIN_NAME`, `ADMIN_INITIAL_PASSWORD`         | primeiro administrador (§3.8)                             |
| `EVENT_NAME` (e opcionalmente `EVENT_SLUG`, `EVENT_TIMEZONE`) | evento padrão                                             |
| `SUPPORT_CONTACT`, `APP_NAME`                                 | opcionais (aparecem na PWA)                               |

Demais variáveis (limites, sessão, retenção) têm padrões seguros: veja `.env.example`. **Não** defina `SEED_DEMO`.

**Serviço `web`:**

| Variável          | Valor                                                                             |
| ----------------- | --------------------------------------------------------------------------------- |
| `PORT`            | `8080`                                                                            |
| `API_UPSTREAM`    | `${{api.RAILWAY_PRIVATE_DOMAIN}}:${{api.PORT}}` (rede privada, http)              |
| `TRUSTED_PROXIES` | `0.0.0.0/0 ::/0` (a borda da Railway sobrescreve `X-Real-IP`; o Caddy usa só ele) |

Se o domínio privado falhar por ser IPv6-only em ambientes antigos, a API já escuta em `::` (IPv4 + IPv6).
Alterar variáveis cria _staged changes_: revise e clique em **Deploy**.

A API **recusa subir** em produção se: segredo < 32 caracteres, igual ao de exemplo ou `APP_SECRET == QR_TOKEN_SECRET`;
`COOKIE_SECURE != true`; `APP_URL` sem https; `SEED_DEMO=true`;
`ADMIN_INITIAL_PASSWORD` de exemplo. A mensagem de erro aparece nos _Deploy Logs_.

### 3.6 E-mail: não é necessário

O produto não envia e-mail. O primeiro acesso do cliente usa CPF/CNPJ + um dado da compra (e-mail, telefone ou nº do
pedido da planilha) e a recuperação de senha é feita pelo administrador (senha temporária de 72 h, em Usuários ou no
detalhe do cliente). Variáveis antigas `MAIL_*`, `SMTP_*` e `RESEND_API_KEY` não são mais lidas: podem ser removidas
do serviço `api`. Configure `SUPPORT_CONTACT` para a página "Esqueceu sua senha?" mostrar o canal da organização.

### 3.7 Domínio público (somente no `web`)

1. **web → Settings → Networking → Generate Domain** (ou _Custom Domain_), com a **porta de destino 8080**.
2. Domínio próprio: crie o CNAME indicado no DNS; o certificado TLS é emitido automaticamente.
3. Copie o endereço final para `APP_URL` da `api` (https, sem barra final) e implante a `api` de novo.
4. **Não** gere domínio para `api` nem para o Postgres.

### 3.8 Primeiro deploy e primeiro acesso do administrador

1. Ordem: Postgres → `api` → `web`. No deploy da `api`, o **pré-deploy** roda `prisma migrate deploy` e o
   `bootstrap`, que cria (uma única vez, de forma idempotente) o evento padrão e o administrador com as variáveis
   `ADMIN_*` e `EVENT_*`. Se o pré-deploy falhar, o deploy não prossegue e a versão anterior continua no ar.
2. Abra `https://<domínio>` → **Entrar da equipe** → e-mail e senha de `ADMIN_EMAIL`/`ADMIN_INITIAL_PASSWORD`.
3. O sistema **exige a troca da senha** no primeiro login. Depois, remova `ADMIN_INITIAL_PASSWORD` das variáveis.
4. Crie as credenciadoras e os demais usuários em **Equipe**, configure o evento e importe a planilha.
   O bootstrap nunca sobrescreve usuários existentes.

### 3.9 Tarefa de retenção (opcional, recomendada)

`node dist/cli/retention.js` aplica a política de retenção (docs/05 §9). Crie um serviço _cron_ da Railway a partir do
mesmo Dockerfile da API (`apps/api/Dockerfile`), com as mesmas variáveis da `api`, _Start Command_
`node dist/cli/retention.js` e agenda diária (ex.: `0 6 * * *`, UTC). Sem isso, nada é eliminado.

## 4. Checklist de produção

- [ ] `APP_ENV=production`, `COOKIE_SECURE=true`, `TRUST_PROXY=1`, `APP_URL` em https igual ao domínio real.
- [ ] `APP_SECRET` e `QR_TOKEN_SECRET` fortes, distintos, em cofre e selados; nenhum segredo no repositório.
- [ ] `SUPPORT_CONTACT` definido (aparece em "Esqueceu sua senha?" e nas páginas de Termos/Privacidade); primeiro acesso testado com um cliente real da planilha.
- [ ] Domínio público **apenas** no `web`; `api` e Postgres sem _Public Access_.
- [ ] Senha inicial do admin trocada e `ADMIN_INITIAL_PASSWORD` removida; sem `SEED_DEMO`.
- [ ] Backups diários/semanais do Postgres ativos e **um restore testado** em um ambiente de teste.
- [ ] Healthchecks verdes (`/healthz` e `/api/v1/health`) e _draining_ configurado.
- [ ] Cabeçalhos: `curl -sI https://<domínio>/` mostra `Strict-Transport-Security`, `X-Content-Type-Options`, `Content-Security-Policy`.
- [ ] Teste ponta a ponta: login da equipe, importação de planilha, emissão de ingresso, validação com a câmera num celular real (exige HTTPS).
- [ ] Alerta de falha de deploy ligado (Project Settings → Notifications) e plano de contato (`SUPPORT_CONTACT`).
- [ ] Tarefa de retenção agendada (§3.9) se a política exigir.

## 5. Atualização e rollback

- **Atualizar**: _push_ em `main` dispara build e deploy dos serviços cujos _watch patterns_ mudaram. Ordem recomendada
  para mudanças de banco: **expandir → migrar → contrair** — migrations devem ser compatíveis com a versão anterior,
  pois ela segue atendendo durante o pré-deploy e a sobreposição (5 s).
- Variáveis alteradas exigem **Deploy** das mudanças pendentes.
- **Rollback**: serviço → **Deployments** → _Rollback_ no deploy anterior saudável. Atenção: o rollback de código **não
  desfaz migrations**. Para reverter schema, restaure um backup (§6) ou publique uma migration corretiva.
- Nunca rode `prisma migrate dev` ou `migrate reset` contra produção (apenas `migrate deploy`).

## 6. Backups e restauração

- Postgres → **Backups**: ative _Daily_ (retido 6 dias) e _Weekly_ (27 dias); faça um **backup manual** antes de
  mudanças arriscadas. Restauração só é possível no **mesmo projeto e ambiente** (restaure e confira antes de apontar o app).
- Apagar o volume apaga os backups. Para retenção externa, agende um `pg_dump` periódico para um bucket
  (via serviço cron com `DATABASE_URL`), e/ou ative a recuperação pontual (PITR).
- Teste a restauração periodicamente: backup que nunca foi restaurado não é backup.
- LGPD: backups também contêm dados pessoais; mantenha o prazo de retenção coerente com a política (docs/05 §9).

## 7. Operação

- **Logs**: _Deploy Logs_ de cada serviço (JSON estruturado; a API não registra segredos, tokens, senhas, QR nem documentos).
- **Escala**: a API é _stateless_ (sessão e limites no banco), então admite várias réplicas sem sessão fixa; a validação
  de ingresso é transacional no banco.
- **Dia do evento**: confirme antes o domínio, o certificado, os backups e faça um teste de validação com a câmera.

## 8. Solução de problemas

### 8.0 Lições do primeiro deploy (16/11/2026)

- **502 no `/api` logo após criar o projeto**: o `web` subiu antes de a rede privada da `api` ficar pronta e o Caddy
  não alcançava `api.railway.internal` (nenhuma consulta DNS registrada em `railway logs --service web --dns`).
  Resolve-se com um redeploy do `web` (`railway service redeploy --service web --yes`) depois que a `api` estiver
  saudável. Em projeto novo, publique a `api` primeiro e o `web` depois.
- **Serviços sem acesso ao repositório**: `railway add --repo ...` falha com "You do not have access to this resource"
  quando o aplicativo do Railway no GitHub não tem acesso ao repositório. Alternativas: autorizar o app do Railway no
  GitHub (Settings → Applications → Railway → acesso ao repositório) e conectar a fonte do serviço no painel, ou
  publicar a partir da máquina com `railway up --service api` / `railway up --service web` (sem deploy automático).
- **Health checks, Dockerfile e reinício** podem ser definidos sem o painel, pela API GraphQL:
  `railway api 'mutation { serviceInstanceUpdate(serviceId: "...", environmentId: "...", input: { healthcheckPath: "/api/v1/health", dockerfilePath: "apps/api/Dockerfile" }) }'`.



| Sintoma                                             | Causa provável                                                    | O que fazer                                                                                                      |
| --------------------------------------------------- | ----------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| Deploy da `api` falha no pré-deploy                 | migration/`bootstrap` falhou ou variável ausente                  | Veja _Deploy Logs_ do pré-deploy; confira `DATABASE_URL` (`${{Postgres.DATABASE_URL}}`) e `ADMIN_*`/`EVENT_NAME` |
| `Configuração inválida: ... em produção ...`        | regra de segurança de `env.ts`                                    | Corrija a variável citada (§3.5)                                                                                 |
| Healthcheck da `api` falha ("service unavailable")  | `PORT` diferente de 3333, ou app escutando só IPv4                | Fixe `PORT=3333` e `HOST=::`                                                                                     |
| Healthcheck do `web` falha                          | `PORT` do `web` ≠ 8080                                            | `PORT=8080` no `web`                                                                                             |
| Tela carrega mas `/api` dá 502/504                  | `API_UPSTREAM` errado ou `api` fora do ar                         | Use `${{api.RAILWAY_PRIVATE_DOMAIN}}:${{api.PORT}}`; nome do serviço deve ser exatamente `api`                   |
| Login funciona e a sessão "cai" / 403 de CSRF       | `APP_URL` diferente do domínio acessado, ou `COOKIE_SECURE=false` | Ajuste `APP_URL` (https, sem barra) e reimplante a `api`                                                         |
| Bloqueio de login para todos / IP sempre igual      | `TRUSTED_PROXIES`/`TRUST_PROXY` errados                           | `web`: `0.0.0.0/0 ::/0`; `api`: `TRUST_PROXY=1`                                                                  |
| Upload de planilha falha (413)                      | arquivo maior que o limite                                        | Limite do Caddy 12 MB; `IMPORT_MAX_FILE_BYTES`                                                                   |
| Build do `web`/`api` não encontra `packages/shared` | Root Directory diferente de `/`                                   | Mantenha a raiz do repositório e `RAILWAY_DOCKERFILE_PATH`                                                       |
| `railway config plan` pede login                    | a CLI exige autenticação até no `plan`                            | `railway login` ou `RAILWAY_API_TOKEN`                                                                           |
| Câmera não abre no celular                          | página sem HTTPS ou permissão negada                              | Acesse pelo domínio https e permita a câmera                                                                     |
