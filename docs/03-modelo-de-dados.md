# 03 · Modelo de dados (PostgreSQL + Prisma)

> **O produto virou o Mirante (17/11/2026).** O app agora é só da equipe (credenciamento + vendas do BRL Experience);
> a área do cliente foi removida, os perfis passaram a ser vários por pessoa e o check-in é por dia. Onde houver
> conflito, **[docs/mirante/README.md](mirante/README.md) prevalece** sobre este documento.

> O arquivo normativo é `apps/api/prisma/schema.prisma` + as migrations SQL. Este documento explica
> **por que** cada tabela, restrição e índice existe. Onde o Prisma não expressa algo (índice único
> parcial, `CHECK`, *trigger*, extensão), a regra vive em SQL dentro da migration — a integridade
> nunca depende só do código da aplicação nem do frontend.

## 1. Convenções

- Tabelas e colunas em `snake_case` (via `@@map`/`@map`); modelos Prisma em `PascalCase`.
- Chaves primárias `uuid` v7 (ordenáveis no tempo, boas para índice; **não são segredo**).
- Datas em `timestamptz` (UTC no banco; exibição no fuso do evento, padrão `America/Sao_Paulo`).
- E-mails em `citext`. Documentos (CPF/CNPJ) normalizados: CPF = 11 dígitos; CNPJ = 12 caracteres
  `[0-9A-Z]` + 2 dígitos verificadores (**o CNPJ alfanumérico é válido desde julho/2026**).
- Segredos (tokens de sessão, do passo 2 do primeiro acesso, de QR) **nunca** em claro: só o *hash*.
- Exclusão física é exceção: registros com histórico são desativados/revogados, não apagados.

## 2. Visão geral

```mermaid
erDiagram
  events ||--o{ ticket_categories : "tem"
  events ||--o{ tickets : "tem"
  events ||--o{ imports : "recebe"
  customers ||--o{ tickets : "possui"
  customers ||--o| users : "conta (perfil CUSTOMER)"
  customers ||--o{ first_access_flows : "token do passo 2"
  ticket_categories ||--o{ tickets : "classifica"
  tickets ||--o{ ticket_validations : "tentativas"
  users ||--o{ ticket_validations : "realiza"
  users ||--o{ sessions : "abre"
  users ||--o{ imports : "envia"
  imports ||--o{ import_rows : "contém"
  imports ||--o{ import_errors : "relata"
  import_rows ||--o{ import_errors : "tem"
  imports ||--o{ tickets : "originou"
```

## 3. Tabelas

### 3.1 `events` — eventos

A v1 opera com um evento, mas todo ingresso, importação e categoria já pertence a um evento.

| Coluna | Tipo | Regra |
|---|---|---|
| `id` | uuid PK | |
| `slug` | text | único |
| `name` | text | obrigatório |
| `description`, `venue` | text? | |
| `starts_at`, `ends_at` | timestamptz? | `CHECK (ends_at IS NULL OR starts_at IS NULL OR ends_at >= starts_at)` |
| `timezone` | text | padrão `America/Sao_Paulo` |
| `status` | enum `DRAFT · ACTIVE · ARCHIVED` | |
| `is_default` | boolean | **índice único parcial** `WHERE is_default` → no máximo um evento padrão |
| `external_qr_requires_confirmation` | boolean (padrão `true`) | QR externo (Eduzz) exige conferência de documento antes de credenciar |
| `created_at`, `updated_at` | timestamptz | |

### 3.2 `customers` — pessoas/empresas autorizadas (base importada)

Uma pessoa é única no sistema pelo documento; seus ingressos é que pertencem a eventos.

| Coluna | Tipo | Regra |
|---|---|---|
| `id` | uuid PK | |
| `document` | text | **único**; `CHECK` de formato conforme `document_type` |
| `document_type` | enum `CPF · CNPJ` | |
| `name` | text? | nome completo ou razão social; nulo se a planilha não trouxe (a API exibe "Nome não informado" e o cliente informa o nome no primeiro acesso) |
| `name_search` | text | `name` em minúsculas e sem acentos (mantido pela aplicação; vazio quando não há nome) |
| `email` | citext? | contato importado; um dos dados de prova do primeiro acesso (com telefone e nº do pedido). O sistema não envia e-mail |
| `phone` | text? | só dígitos |
| `created_at`, `updated_at` | timestamptz | |

Índices: único em `document`; `document text_pattern_ops` (busca por prefixo na porta);
**GIN trigram** em `name_search` (busca por nome "contém", insensível a acento); `email`.

### 3.3 `users` — contas de acesso (os três perfis)

| Coluna | Tipo | Regra |
|---|---|---|
| `id` | uuid PK | |
| `role` | enum `ADMIN · CREDENTIALER · CUSTOMER` | |
| `name` | text | |
| `email` | citext? | **único parcial** entre a equipe: `WHERE role IN ('ADMIN','CREDENTIALER')`; `CHECK (role = 'CUSTOMER' OR email IS NOT NULL)` — só o cliente pode não ter e-mail (copiado do cadastro no primeiro acesso) |
| `phone` | text? | |
| `password_hash` | text | Argon2id |
| `must_change_password` | boolean | senha temporária emitida pelo admin |
| `temporary_password_expires_at` | timestamptz? | fim dos 72 h da senha temporária (§8.8); NULL = sem prazo (admin de bootstrap) ou já trocada; vencida → login recusado como credencial inválida |
| `password_changed_at` | timestamptz? | |
| `is_active` | boolean | desativação revoga todas as sessões |
| `deactivated_at`, `last_login_at` | timestamptz? | |
| `customer_id` | uuid? FK → `customers` (`RESTRICT`) | **único**: um cadastro importado tem no máximo uma conta |
| `terms_accepted_at`, `terms_version` | | aceite dos termos (LGPD) |
| `created_by_id` | uuid? FK → `users` (`SET NULL`) | |
| `created_at`, `updated_at` | timestamptz | |

`CHECK ((role = 'CUSTOMER') = (customer_id IS NOT NULL))` — conta de cliente sempre vinculada ao
cadastro importado; conta de equipe nunca. O login do cliente é pelo documento do `customer`
vinculado; o da equipe, pelo e-mail.

### 3.4 `ticket_categories` — tipos/categorias de ingresso

`id`, `event_id` FK, `name`, `name_key` (normalizado) — **único** `(event_id, name_key)`.

### 3.5 `tickets` — ingressos

| Coluna | Tipo | Regra |
|---|---|---|
| `id` | uuid PK | |
| `event_id` | uuid FK → `events` (`RESTRICT`) | |
| `customer_id` | uuid FK → `customers` (`RESTRICT`) | titular |
| `category_id` | uuid? FK → `ticket_categories` (`SET NULL`) | |
| `status` | enum `PENDING · VALIDATED · REVOKED` | `PENDING` = autorizado e ainda não utilizado |
| `source` | enum `SPREADSHEET · EDUZZ` | origem da autorização |
| `external_order_id` | text? | nº do pedido/fatura na origem |
| `external_ticket_id` | text? | identificador do ingresso na origem (Eduzz) |
| `import_id` | uuid? FK → `imports` (`SET NULL`) | importação que criou o ingresso |
| `token_nonce` | bytea? | aleatório (16 bytes) — insumo da derivação do QR nativo |
| `token_hash` | text? | **único** — SHA-256 do token do QR nativo |
| `short_code_hash` | text? | **único** — **HMAC-SHA256** (chave derivada de `QR_TOKEN_SECRET`) do código curto digitável (§8.1) |
| `token_version` | int (padrão 0) | incrementa a cada reemissão do QR |
| `digital_issued_at` | timestamptz? | quando o ingresso digital (QR nativo) foi emitido |
| `validated_at` | timestamptz? | cópia do horário da validação aprovada |
| `revoked_at`, `revoked_reason` | | |
| `revoked_by_id` | uuid? FK → `users` (`SET NULL`) | quem revogou manualmente (§8.3) |
| `revoked_import_id` | uuid? FK → `imports` (`SET NULL`) | importação que revogou (só ela pode restaurar) |
| `created_at`, `updated_at` | timestamptz | |

Restrições:

- `CHECK ((status = 'VALIDATED') = (validated_at IS NOT NULL))`.
- `CHECK` de consistência do QR: `token_nonce`, `token_hash`, `short_code_hash` e `digital_issued_at` são todos nulos ou todos preenchidos.
- `CHECK tickets_revoked_consistency_chk ((status = 'REVOKED') = (revoked_at IS NOT NULL))`.
- ***Trigger* `tickets_validated_terminal`** (`BEFORE UPDATE`, SQLSTATE `CRD02`): ingresso `VALIDATED` é terminal — não muda de situação, titular, evento nem horário de validação.
- **Único parcial** `tickets_external_ticket_key` `(event_id, external_ticket_id) WHERE external_ticket_id IS NOT NULL` — chave de reconciliação; **a origem não faz parte da identidade** (§8.2).
- **Único parcial** `(event_id, customer_id, COALESCE(external_order_id, '')) WHERE external_ticket_id IS NULL` — sem identificador de ingresso, vale "um ingresso por cliente por pedido"; reimportar a mesma planilha não duplica.

Índices: `(event_id, status)`, `(customer_id)`, `(event_id, category_id)`, `(event_id, validated_at)`, `(event_id, external_order_id)`.

**O QR nativo não guarda dado pessoal nem o token em claro.** O token é derivado por
`HMAC-SHA256(QR_TOKEN_SECRET, "qr:v1" ‖ ticket.id ‖ token_nonce ‖ token_version)` (160 bits,
Base32 Crockford) e reexibido ao cliente por recálculo; o banco só conhece o *hash*. Um vazamento do
banco, sozinho, não permite fabricar QR Codes.

### 3.6 `ticket_validations` — tentativas de credenciamento (somente inserção)

Cada tentativa que **chega a um ingresso** gera uma linha. Tentativas com código desconhecido não
têm ingresso e ficam apenas em `audit_logs`.

| Coluna | Tipo | Regra |
|---|---|---|
| `id` | uuid PK | |
| `ticket_id` | uuid FK → `tickets` (`RESTRICT`) | |
| `event_id` | uuid FK → `events` (`RESTRICT`) **NOT NULL** | evento do ingresso no momento da tentativa (§8.4) |
| `validated_by_id` | uuid FK → `users` (`RESTRICT`) | responsável pela operação |
| `outcome` | enum `APPROVED · DUPLICATE · REVOKED` | aprovada · tentativa de reuso · ingresso sem autorização |
| `method` | enum `QR_NATIVE · QR_EXTERNAL · SHORT_CODE · MANUAL_SEARCH` | origem da validação |
| `request_id` | uuid? | chave de idempotência gerada pelo aparelho a cada leitura |
| `ip` | inet? | |
| `user_agent` | text? | truncado em 512 |
| `created_at` | timestamptz | horário da tentativa |

Restrições — o coração da regra "validação única":

- **Único parcial `(ticket_id) WHERE outcome = 'APPROVED'`** → um ingresso tem no máximo uma validação aprovada, garantido pelo banco mesmo que o código falhe.
- **Único parcial `(validated_by_id, request_id) WHERE request_id IS NOT NULL`** → repetição de rede da mesma leitura devolve o mesmo resultado em vez de virar "já utilizado".
- ***Trigger* `BEFORE UPDATE OR DELETE`** que rejeita qualquer alteração (tabela *append-only*). A exclusão só é aceita dentro da rotina de retenção, que define `SET LOCAL app.retention_purge = 'on'`.

Índices: `(ticket_id, created_at)`, `(event_id, created_at)`, `(validated_by_id, created_at DESC)`, `(created_at DESC) WHERE outcome = 'APPROVED'`.

### 3.7 `imports`, `import_rows`, `import_errors` — importação de planilhas

**`imports`** (índice único parcial `imports_one_processing_per_event` `(event_id) WHERE status = 'PROCESSING'` — uma importação em processamento por evento, §8.2): `id`, `event_id` FK, `uploaded_by_id` FK → `users` (`RESTRICT`), `file_name`,
`file_type` (`XLSX · CSV`), `file_size_bytes`, `file_sha256`, `sheet_name?`, `source`
(`SPREADSHEET · EDUZZ`), `status` (`UPLOADED → VALIDATED → PROCESSING → COMPLETED | FAILED | CANCELED`),
`headers` jsonb, `mapping` jsonb, `options` jsonb, contadores (`total_rows`, `valid_rows`,
`invalid_rows`, `duplicate_rows`, `existing_rows`, `created_customers`, `updated_customers`,
`created_tickets`, `updated_tickets`, `skipped_rows`, `failed_rows`), `processed_rows`,
`heartbeat_at`, `started_at`, `finished_at`, `created_at`, `updated_at`.

**`import_rows`** (área de preparo + resultado por linha): `id`, `import_id` FK (`CASCADE`),
`row_number`, `raw` jsonb (valores originais por cabeçalho), `data` jsonb (campos normalizados),
`analysis` (`NEW · NEW_TICKET · UPDATE · UNCHANGED · DUPLICATE_IN_FILE · INVALID`), `result`
(`CREATED · UPDATED · SKIPPED · FAILED`, nulo antes da confirmação), `customer_id?`, `ticket_id?`.
Único `(import_id, row_number)`; índice `(import_id, analysis)`.

**`import_errors`** (relatório): `id`, `import_id` FK (`CASCADE`), `import_row_id` FK (`CASCADE`),
`row_number`, `field?`, `code`, `severity` (`ERROR · WARNING`), `message`. Índice `(import_id, severity)`.

O arquivo original **não é guardado**: as linhas são extraídas para `import_rows` e o binário é
descartado (minimização de dados; `file_sha256` permite detectar reenvio).

### 3.8 `sessions` — sessões de acesso

`id`, `user_id` FK (`CASCADE`), `token_hash` (**único**; SHA-256 do token opaco de 256 bits),
`created_at`, `last_seen_at`, `idle_expires_at`, `expires_at` (limite absoluto), `revoked_at?`,
`revoked_reason?`, `ip?`, `user_agent?`. Índices `(user_id)`, `(expires_at)`.

### 3.9 (removida) `password_reset_tokens`

A tabela foi removida (migration `no_email`): a recuperação de senha é feita pelo administrador (senha
temporária de 72 h), sem link por e-mail.

### 3.10 `first_access_flows` — token do passo 2 do primeiro acesso

`id`, `customer_id` FK (`CASCADE`), `token_hash` (**único**), `consumed_at?`, `expires_at` (15 min), `ip?`,
`user_agent?`, `created_at`. Só existe depois que CPF/CNPJ + dado da compra conferiram; uso único (consumo atômico).
As colunas de código/e-mail/tentativas/reenvio foram **removidas** (e não tornadas anuláveis): não têm mais sentido
e deixá-las só confundiria. Os fluxos antigos foram apagados na migration (eram de curta duração).

### 3.11 `rate_limits` — contadores de proteção contra força bruta

`key` text PK (ex.: `login:id:<hash>`, `login:ip:<ip>`, `first-access:ip:<ip>`), `hits`,
`window_start`, `blocked_until?`, `updated_at`. Atualização atômica por `INSERT … ON CONFLICT DO UPDATE`.
Persistir no banco faz o bloqueio sobreviver a reinícios e valer entre réplicas.

### 3.12 `audit_logs` — trilha de auditoria (somente inserção)

`id`, `occurred_at`, `action` (ex.: `auth.login.success`, `ticket.validation.duplicate`), `outcome`
(`SUCCESS · FAILURE`), `actor_user_id?` (**sem FK**, de propósito: o registro sobrevive ao usuário),
`actor_role?`, `actor_label?`, `entity_type?`, `entity_id?`, `event_id?`, `ip?`, `user_agent?`,
`request_id?`, `metadata` jsonb. Mesmo *trigger* *append-only* de `ticket_validations`.
Índices: `(occurred_at DESC)`, `(action, occurred_at DESC)`, `(actor_user_id, occurred_at DESC)`,
`(entity_type, entity_id)`.

`metadata` nunca contém senha, token, código OTP, conteúdo de QR nem documento completo.

## 4. Regras de integridade ↔ requisitos

| Requisito | Garantia no banco |
|---|---|
| Um ingresso pertence a um evento | FK `tickets.event_id` `NOT NULL` |
| No máximo uma validação aprovada por ingresso | único parcial em `ticket_validations(ticket_id) WHERE outcome='APPROVED'` + `UPDATE … WHERE status='PENDING'` atômico |
| Dois credenciadores simultâneos | bloqueio de linha do `UPDATE` condicional (READ COMMITTED reavalia o predicado) |
| Toda validação ligada ao ingresso e ao responsável | FKs `NOT NULL` com `RESTRICT` |
| Histórico imutável | *triggers* *append-only* em `ticket_validations` e `audit_logs` |
| Usuário com histórico não pode ser excluído | `RESTRICT` em `ticket_validations.validated_by_id` e `imports.uploaded_by_id` |
| Importação não duplica | únicos em `customers.document` e nos dois índices parciais de `tickets` |
| Conta do cliente vinculada ao cadastro importado | `users.customer_id` único + `CHECK` de perfil |
| Um único evento padrão | único parcial `events(is_default) WHERE is_default` |

## 5. Extensões PostgreSQL

`citext` (e-mails), `pg_trgm` (busca por nome). `gen_random_uuid()` não é necessário (UUID v7 gerado
pela aplicação). Ambas estão disponíveis no PostgreSQL do Railway.

## 6. Retenção

Rotina `retention` (CLI da API, agendável): apaga sessões e tokens expirados, fluxos de primeiro
acesso vencidos, contadores de *rate limit* antigos, linhas de preparo de importações concluídas
há mais de `RETENTION_IMPORT_ROWS_DAYS` e, se configurado, `audit_logs` além de
`RETENTION_AUDIT_DAYS`. Detalhes e bases legais em `05-seguranca-lgpd.md`.
