# Mirante · mapa da especificação para a implementação

> **Este documento prevalece** sobre `docs/03-modelo-de-dados.md` e `docs/04-regras-e-fluxos.md` onde houver conflito.
> Ele não contém dados internos (folha, custos, prêmios, valores dos marcos, comissão, base da Atena): esses dados
> ficam **no banco**, editáveis pelo admin, e entram por carga. O repositório é público.

O Credenciador virou o **Mirante**: app **só da equipe** do BRL Experience 2026 (20 e 21/11/2026) para credenciamento,
vendas com tag, caixa com comprovante, meta ao vivo, ranking, avisos, cronograma e a assistente Atena. O cliente nunca
usa o app; a única tela pública é o **formulário de fechamento do pedido** (F9).

Fontes: pacote de especificação do Mirante (docs 00 a 10, telas `*.dc.html`, capturas) e, do Credenciador, a
infraestrutura, a segurança e a arquitetura (`docs/01`, `docs/05`, `docs/07`). Contrato: `packages/shared/src`.
Banco: `apps/api/prisma/schema.prisma` + migration `20261117180000_mirante`.

---

## 1. Decisões de arquitetura

| Tema | Decisão |
|---|---|
| Mantido | Monorepo, NestJS 12 + Prisma 7 + PostgreSQL 18, sessão em cookie + CSRF, guardas globais, auditoria append-only, limite de taxa no banco, Swagger, Vitest com banco real por arquivo, Playwright, Docker/Railway, PWA (vite-plugin-pwa generateSW), contrato Zod em `packages/shared` |
| Nome | Visível: **Mirante** (UI, manifest, documentos). Internos (`@credenciador/*`, repositório, serviços do Railway, domínio) não mudam agora |
| Área do cliente | **Removida**: login de cliente, primeiro acesso, `/tickets/mine`, `/cliente`, perfil CUSTOMER, `first_access_flows`, termos/privacidade do cliente. O cliente é **participante** (customers + tickets) |
| Perfis | `ADMIN`, `LEADER`, `CASHIER`, `SELLER`, `CREDENTIALER`; **vários por pessoa** (`users.roles`). Autorização = "qualquer um destes" (`ROLE_GROUPS`, `hasAnyRole`) |
| Login | CPF, WhatsApp (com DDD) ou e-mail + senha. 11 dígitos: a API tenta CPF e WhatsApp (`55`+dígitos) e confere a senha do candidato. **O admin do bootstrap e a equipe antiga continuam entrando pelo e-mail** (bootstrap aceita `ADMIN_CPF`/`ADMIN_WHATSAPP` opcionais) |
| Convite | Uso único, 48 h, link `APP_URL/convite#<token>` (token no fragmento) enviado pelo admin por `wa.me`. Aceitar = criar senha + sessão; foto logo depois (`PUT /profile/photo`). Reenviar revoga o anterior |
| Status da pessoa | `INVITED` → `ACTIVE`; `BLOCKED` (derruba sessões na hora + SSE `sessao:encerrada`); `DEACTIVATED` (sem apagar: vendas continuam creditadas) |
| Diárias | `staff_access_days`: primeiro e último acesso por pessoa e dia (fuso do evento), gravado pelo `SessionGuard` (1 escrita por pessoa/dia em cache de memória) |
| Arquivos | No PostgreSQL (`stored_files`, bytea, sha256, dono, finalidade). Só por `GET /files/:id` autenticado com checagem por finalidade. 5 MiB; JPEG/PNG/WebP (+PDF para comprovante), conferidos pela assinatura do conteúdo. Comprovante comprimido no aparelho (~1600 px) |
| Tempo real | **SSE** `GET /stream` autenticado pela sessão; barramento em memória (1 réplica). Sem replay: ao reconectar a PWA invalida as consultas |
| Web Push | `web-push` + VAPID (`VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`); sem chaves fica desligado sem erro. SW: `importScripts('/push-sw.js')` no generateSW |
| Atena | `@anthropic-ai/sdk`, `ANTHROPIC_API_KEY` só no servidor, modelo em `ATENA_MODEL`. **Base de conhecimento no banco** (`assistant_knowledge`), editada pelo admin; sem chave ou sem base: "Atena indisponível" amigável. Histórico curto por pessoa |
| Check-in | **Por dia**: participante "ativo" no dia em que tem check-in aprovado; dia 21 aceita novo. Motor atual mantido (transação, lock, idempotência por `requestId`, auditoria) com unicidade "um APPROVED por ingresso **por `event_day`**". QR do crachá = código do ingresso Eduzz (caminho de QR externo); QR nativo `CRD1:` mantido |
| Participante | `customers` (pessoa) ganha empresa, cargo, faturamento, colaboradores, CNPJ, telefone original/atual (quem e quando alterou), revisão. `tickets` ganha `origin` (venda/cortesia); tipo de ingresso = **categoria** (selo VIP/Gold/Silver por `ticketTierFromCategory`) |
| Importação | Modo `TICKETS` (Eduzz, como hoje) e `ENRICH` (Typeform: CPF → e-mail → nome, este marcado para revisão). Mesmo módulo (mapeamento, análise, relatório) |
| Dinheiro | Sempre **centavos inteiros**; desconto em pontos-base (500 = 5%) |
| Ficha do cliente | Vendedor vê telefone e e-mail completos; **CPF mascarado com botão "Mostrar CPF" auditado** (mantém a regra "documento completo só por ação auditada") |

## 2. Perfis e matriz de permissões

Grupos (`packages/shared/src/enums.ts → ROLE_GROUPS`): `ALL_STAFF` · `CHECKIN` = CREDENTIALER, ADMIN · `CLIENT_DESK` =
SELLER, CASHIER, LEADER, ADMIN · `SALES` = SELLER, LEADER, ADMIN · `CASHIER_DESK` = CASHIER, ADMIN · `APPROVERS` =
LEADER, ADMIN · `MY_SALES` = SELLER, LEADER, ADMIN · `REPORTS` = LEADER, ADMIN · `ADMIN`.

"Time" de um líder = pessoas com `leader_id` = ele. Escopo de objeto é sempre conferido no servidor.

| Função | Grupo / regra | API | PWA (tela do protótipo) |
|---|---|---|---|
| F1 Cadastro da equipe, convite, bloquear, desativar, diárias | ADMIN | `/users*` | `/painel/equipe` (Equipe) |
| F2 Primeiro acesso (foto + senha) | público + ALL_STAFF | `/auth/invite/*`, `PUT /profile/photo` | `/convite` (Acesso), `/bem-vindo` (BemVindo) |
| F3 Importação Eduzz + Typeform | ADMIN | `/imports*` | `/painel/importacoes` |
| F4 Check-in QR/manual, ocorrências | CHECKIN | `POST /tickets/validate`, `/checkin/*`, `GET /customers/search` | `/credenciamento` (Scanner, CheckinOk) |
| F5 Ativos e ficha; editar telefone | CLIENT_DESK | `/participants*` | `/clientes` (Busca), `/clientes/:id` (Ficha) |
| F6 WhatsApp por modelo | CLIENT_DESK; editar modelos: ADMIN | `/message-templates*`, `/participants/:id/whatsapp`, `/whatsapp-contacts` | `/clientes/:id/whatsapp` (WhatsApp), `/painel/mensagens` |
| F7 Cardápio | ver: ALL_STAFF; editar: ADMIN | `/products*` | `/cardapio` (Cardapio), `/painel/cardapio` |
| F8 Pedido e tag; bloqueio de segundo vendedor | montar/fechar: SALES; venda sem credenciamento: CASHIER_DESK; trocar tag: ADMIN | `/orders*` | `/pedidos/novo` (Pedido), `/pedidos/:id` (Fechado) |
| F9 Formulário de fechamento | **público** (token) | `/public/order-form/*` | `/formulario` (sem protótipo; DS) |
| F10 Caixa, pagamento, comprovante, conferência, NF | registrar: CLIENT_DESK (vendedor só os seus); conferir: ADMIN | `POST /files`, `/orders/:id/payments`, `/payments*`, `/reports/export/invoices` | `/caixa` (Caixa), `/pedidos/:id/pagamento` (Comprovante), `/painel/financeiro` |
| F11 Cancelamento | pedir: CLIENT_DESK; aprovar: APPROVERS | `/orders/:id/cancellation-requests`, `/approvals*` | `/pedidos/:id`, `/aprovacoes` |
| F12 Meta global | ver: ALL_STAFF; marcos: ADMIN | `/goal*` | Início, Painel, Telão, `/painel/meta` |
| F13 Ranking e Minhas vendas | ranking: ALL_STAFF; minhas vendas: MY_SALES | `/ranking`, `/sales/mine` | `/ranking` (Ranking), `/vendas` (MinhasVendas) |
| F14 Avisos de venda + preferências | ALL_STAFF | `/notices*`, `PATCH /profile/preferences`, `/push/*`, SSE | `/avisos` (Avisos) |
| F15 Comunicado do admin | ADMIN | `/announcements*` | `/painel/comunicados` (Comunicado) |
| F16 Cronograma e informações do evento | ver: ALL_STAFF; editar: ADMIN | `/schedule*`, `PATCH /events/:id` | `/cronograma` (Cronograma), `/painel/cronograma`, `/painel/evento` |
| F17 Atena | ALL_STAFF; base: ADMIN | `/atena*` | `/atena` (Atena), `/painel/atena` |
| F18 Aprovações (desconto e cancelamento) | APPROVERS (líder: só o time) | `/approvals*` | `/aprovacoes` (Aprovacoes) |
| F19 Painel e relatórios | ADMIN; vendas: REPORTS (líder: time) | `/reports/*` | `/painel*` (Painel) |
| F20 Telão | ALL_STAFF (logado) | `/goal`, `/ranking`, SSE | `/telao` (Telao) |

Matriz do doc 02 aplicada: comprovantes → vendedor os seus, caixa todos, líder do time, admin todos (`GET /files/:id`).
Desconto do vendedor = 0%. Troca de tag nem o líder faz.

## 3. Rotas da API (`/api/v1`)

Contrato de cada rota no comentário de cabeçalho do arquivo indicado (`packages/shared/src/contracts/`). `pub` = `@Public()`.

| Método | Caminho | Perfis | Contrato |
|---|---|---|---|
| POST | `/auth/login` | pub | auth.ts |
| POST | `/auth/logout` · GET `/auth/session` | ALL_STAFF | auth.ts |
| POST | `/auth/invite/inspect` · `/auth/invite/accept` | pub (limite por IP e token) | auth.ts |
| GET/PATCH | `/profile` · `/profile/preferences` | ALL_STAFF | profile.ts |
| PUT/DELETE | `/profile/photo` | ALL_STAFF | profile.ts |
| POST | `/profile/change-password` · GET `/profile/sessions` · DELETE `/profile/sessions/:id` · POST `/profile/sessions/revoke-others` | ALL_STAFF | profile.ts |
| GET/POST | `/users` · POST `/users/batch` · GET `/users/leaders` | ADMIN | users.ts |
| GET/PATCH | `/users/:id` · POST `/users/:id/{invite,block,unblock,deactivate,reactivate}` · GET `/users/:id/access-days` | ADMIN | users.ts |
| GET | `/public/config` | pub | events.ts |
| GET | `/events/current` · `/events/:id/categories` | ALL_STAFF | events.ts |
| GET · PATCH | `/events` · `/events/:id` | ADMIN | events.ts |
| POST · GET | `/files` · `/files/:id` | CLIENT_DESK · ALL_STAFF (checagem por finalidade) | files.ts |
| GET | `/stream` | ALL_STAFF | realtime.ts |
| GET · POST | `/push/config` · `/push/subscriptions` · `/push/subscriptions/remove` | ALL_STAFF | push.ts |
| POST | `/tickets/validate` | CHECKIN | tickets.ts |
| GET/POST | `/tickets` · `/tickets/:id` · `/tickets/:id/{revoke,restore,reissue}` | ADMIN | tickets.ts |
| GET | `/validations` | CHECKIN (credenciador: só os seus) | validations.ts |
| GET · POST | `/checkin/summary` · `/checkin/incidents` · `/checkin/corrections` | CHECKIN | checkin.ts |
| GET | `/checkin/incidents` | ADMIN | checkin.ts |
| GET | `/badge-labels/tickets/:ticketId` | CHECKIN | badge-labels.ts |
| POST | `/badge-labels/prints` (kind BATCH só ADMIN) | CHECKIN | badge-labels.ts |
| POST | `/badge-labels/batch` | ADMIN | badge-labels.ts |
| GET | `/customers/search` | CHECKIN | customers.ts |
| GET/PATCH/POST | `/customers` · `/customers/:id` · `/customers/:id/reveal-document` | ADMIN | customers.ts |
| GET · POST | `/participants` · `/participants/lookup-qr` | CLIENT_DESK | participants.ts |
| GET · PATCH · POST | `/participants/:customerId` · `/participants/:customerId/phone` · `/participants/:customerId/reveal-document` | CLIENT_DESK | participants.ts |
| GET | `/participants/:customerId/whatsapp` | CLIENT_DESK | messaging.ts |
| GET · POST/PATCH | `/message-templates` · `/message-templates[/:id]` | CLIENT_DESK · ADMIN | messaging.ts |
| POST | `/whatsapp-contacts` | CLIENT_DESK | messaging.ts |
| * | `/imports*` (como no Credenciador) | ADMIN | imports.ts |
| GET · POST/PATCH | `/products[/:id]` | ALL_STAFF · ADMIN | products.ts |
| POST | `/orders` | SALES; CASHIER_DESK com `direct` | orders.ts |
| GET | `/orders` · `/orders/:id` | CLIENT_DESK (escopo por perfil) | orders.ts |
| PUT · POST | `/orders/:id/items` · `/orders/:id/close` · `/orders/:id/discard` | dono, líder do time, ADMIN | orders.ts |
| PUT | `/orders/:id/partner` | dono, líder do time, ADMIN (sem pagamento; OPEN/CLOSED/FORM_FILLED) | orders.ts |
| POST | `/orders/:id/form-link/renew` | CLIENT_DESK (escopo do GET); CLOSED/FORM_FILLED/PAID com `formPending`; renova a validade do link por 7 dias | orders.ts |
| PATCH · POST | `/orders/:id/seller` · `/orders/:id/contract-signed` | ADMIN | orders.ts |
| POST | `/public/order-form/inspect` · `/lookup` (CEP ViaCEP, CNPJ BrasilAPI; 60/h por token) · `/submit` | pub (limite por IP e token) | order-form.ts |
| POST | `/orders/:id/payments` | CLIENT_DESK | payments.ts |
| GET · POST | `/payments` · `/payments/:id/reconcile` | CASHIER, ADMIN · ADMIN | payments.ts |
| POST | `/orders/:id/discount-requests` · `/orders/:id/cancellation-requests` | dono/CLIENT_DESK | approvals.ts |
| POST | `/discount-requests/:id/withdraw` · `/cancellation-requests/:id/withdraw` | quem pediu, ADMIN | approvals.ts |
| GET · POST | `/approvals` · `/approvals/discounts/:id/decision` · `/approvals/cancellations/:id/decision` | APPROVERS | approvals.ts |
| POST | `/cancellation-requests/:id/refund-receipt` | CASHIER_DESK | approvals.ts |
| GET · POST/PATCH/DELETE | `/goal` · `/goal/milestones[/:id]` | ALL_STAFF · ADMIN | goal.ts |
| GET | `/ranking` · `/sales/mine` | ALL_STAFF · MY_SALES | ranking.ts |
| GET · POST | `/notices` · `/notices/unread-count` · `/notices/read` | ALL_STAFF | notices.ts |
| POST/GET | `/announcements` · `/announcements/:id/cancel` · `/announcements/audience-count` | ADMIN | notices.ts |
| GET · POST/PATCH/DELETE | `/schedule` · `/schedule[/:id]` | ALL_STAFF · ADMIN | schedule.ts |
| GET · POST · DELETE | `/atena` · `/atena/messages` | ALL_STAFF | assistant.ts |
| GET/PUT | `/atena/knowledge` | ADMIN | assistant.ts |
| GET | `/reports/overview` · `/reports/checkins` · `/reports/finance` · `/reports/export/:dataset` | ADMIN | reports.ts |
| GET | `/reports/sales` | REPORTS | reports.ts |
| GET | `/audit-logs` | ADMIN | audit.ts |
| GET | `/health` | pub | events.ts |

Removidas: `/auth/first-access*`, `/tickets/mine`, `/customers/:id/reset-access`, `/users/:id/reset-access`,
`DELETE /users/:id`, `/dashboard/admin` (→ `/reports/overview`), `/dashboard/credentialer` (→ `/checkin/summary`).
Rotas estáticas antes das dinâmicas (ex.: `/users/leaders` antes de `/users/:id`; `/participants/lookup-qr` antes de
`/participants/:customerId`): a ordem dos módulos/handlers no Nest importa.

## 4. Rotas da PWA

Páginas em `apps/web/src/features/<feature>/pages/`. Guarda de rota por grupo (o backend é quem autoriza de fato).

| Caminho | Tela do protótipo | Arquivo | Perfis |
|---|---|---|---|
| `/` | Main | `opening/pages/OpeningPage.tsx` (logado → `/inicio`; ADMIN em tela ≥ 1024 px → `/painel`) | pub |
| `/entrar` | (sem protótipo; identidade da Main) | `auth/pages/LoginPage.tsx` | pub |
| `/convite` | Acesso | `auth/pages/InviteAcceptPage.tsx` | pub |
| `/formulario` | telas 22 e 23 do pacote de ajuste (claro por padrão, opção de escuro): empresa, quem assina, sócio (+30%), dados recebidos com "Pagar no caixa do evento" | `order-form/pages/OrderFormPage.tsx` | pub |
| `/instalar` | (existente) | `pwa/pages/InstallPage.tsx` | pub |
| `/bem-vindo` | BemVindo | `opening/pages/WelcomePage.tsx` | ALL_STAFF |
| `/alterar-senha` | (existente) | `account/pages/ChangePasswordRequiredPage.tsx` | ALL_STAFF |
| (componente) | Carregando | `design-system/mirante/ExperienceLoader.tsx` | todos |
| `/inicio` | Home | `home/pages/HomePage.tsx` | ALL_STAFF |
| `/clientes` | Busca | `participants/pages/ParticipantsPage.tsx` | CLIENT_DESK |
| `/clientes/:customerId` | Ficha | `participants/pages/ParticipantPage.tsx` | CLIENT_DESK |
| `/clientes/:customerId/whatsapp` | WhatsApp | `whatsapp/pages/WhatsappPage.tsx` | CLIENT_DESK |
| `/cardapio` | Cardapio | `catalog/pages/CatalogPage.tsx` | ALL_STAFF |
| `/pedidos/novo` (`?cliente=&produto=&direto=1`) | Pedido | `orders/pages/NewOrderPage.tsx` | SALES, CASHIER_DESK (direto) |
| `/pedidos/:orderId` | Fechado (OPEN: edição no estilo Pedido) | `orders/pages/OrderPage.tsx` | CLIENT_DESK |
| `/pedidos/:orderId/pagamento` | Comprovante | `cashier/pages/PaymentPage.tsx` | CLIENT_DESK |
| `/caixa` | Caixa | `cashier/pages/CashierPage.tsx` | CASHIER_DESK |
| `/vendas` | MinhasVendas | `my-sales/pages/MySalesPage.tsx` | MY_SALES |
| `/ranking` | Ranking | `ranking/pages/RankingPage.tsx` | ALL_STAFF |
| `/atena` | Atena | `assistant/pages/AssistantPage.tsx` | ALL_STAFF |
| `/avisos` | Avisos | `notices/pages/NoticesPage.tsx` | ALL_STAFF |
| `/cronograma` | Cronograma | `schedule/pages/SchedulePage.tsx` | ALL_STAFF |
| `/credenciamento` | Scanner + CheckinOk (camada de resultado) | `door/pages/ScannerPage.tsx` | CHECKIN |
| `/credenciamento/buscar` | (busca da porta) | `door/pages/DoorSearchPage.tsx` | CHECKIN |
| `/aprovacoes` | Aprovacoes | `approvals/pages/ApprovalsPage.tsx` | APPROVERS |
| `/perfil` | (existente, ajustado) | `profile/pages/ProfilePage.tsx` | ALL_STAFF |
| `/telao` | Telao (sempre escuro, tela cheia) | `wallboard/pages/WallboardPage.tsx` | ALL_STAFF |
| `/painel` | Painel (Visão geral) | `panel/pages/OverviewPage.tsx` | ADMIN |
| `/painel/credenciamento` | Painel | `panel/pages/CheckinReportPage.tsx` | ADMIN |
| `/painel/vendas` | Painel | `panel/pages/SalesReportPage.tsx` | REPORTS |
| `/painel/financeiro` | (DS) | `finance/pages/FinancePage.tsx` | ADMIN |
| `/painel/equipe` · `/nova` · `/:userId` | Equipe | `team/pages/{TeamPage,NewStaffPage,StaffPage}.tsx` | ADMIN |
| `/painel/cardapio` | (DS) | `catalog/pages/ProductsAdminPage.tsx` | ADMIN |
| `/painel/comunicados` | Comunicado | `announcements/pages/AnnouncementsPage.tsx` | ADMIN |
| `/painel/aprovacoes` | Aprovacoes | `approvals/pages/ApprovalsPage.tsx` (no layout do painel) | APPROVERS |
| `/painel/meta` | (DS) | `goal/pages/MilestonesAdminPage.tsx` | ADMIN |
| `/painel/cronograma` | (DS) | `schedule/pages/ScheduleAdminPage.tsx` | ADMIN |
| `/painel/mensagens` | (DS) | `whatsapp/pages/TemplatesAdminPage.tsx` | ADMIN |
| `/painel/atena` | (DS) | `assistant/pages/KnowledgeAdminPage.tsx` | ADMIN |
| `/painel/evento` | (DS) | `admin-event/pages/EventSettingsPage.tsx` | ADMIN |
| `/painel/participantes[/:customerId]` | (existente) | `admin-customers/pages/*` | ADMIN |
| `/painel/ingressos[/:ticketId]` | (existente) | `admin-tickets/pages/*` | ADMIN |
| `/painel/etiquetas` | 04b (lote) | `admin-badge-labels/pages/BadgeLabelsPage.tsx` (etiquetas por categoria; QL-800) | ADMIN |
| `/painel/importacoes[/nova\|/:importId]` | (existente) | `admin-imports/pages/*` | ADMIN |
| `/painel/credenciamentos` | (existente + ocorrências) | `admin-validations/pages/ValidationsPage.tsx` | ADMIN |
| `/painel/auditoria` | (existente) | `admin-audit/pages/AuditPage.tsx` | ADMIN |

Removidas: `/primeiro-acesso`, `/recuperar-senha`, `/termos`, `/privacidade`, `/cliente/*`, `/admin/*`,
`/credenciador/*` (substituídas pelas rotas acima).

## 5. Navegação por perfil

- Fluxo: Abertura (`/`) → Entrar → Carregando → **Bem-vindo** (some em ~2,4 s; "Entrar agora" pula) → **Início**
  ("Olá, primeiro nome!"). Convite: `/convite` → foto + senha → Bem-vindo → Início (dica "Adicionar à tela de início").
- Barra inferior flutuante (`MiranteBottomBar`), **Atena (coruja) sempre no centro**, Início à esquerda e Ranking à direita:

| Quem | Barra |
|---|---|
| Tem SELLER, LEADER ou ADMIN | Início · **Clientes** · Atena · **Vendas** · Ranking (protótipo) |
| CASHIER sem os acima | Início · **Caixa** · Atena · **Clientes** · Ranking |
| Só CREDENTIALER | Início · **Credenciar** · Atena · **Avisos** · Ranking |

- O Início mostra atalhos das **outras áreas** da pessoa: Credenciamento (CHECKIN), Caixa (CASHIER_DESK),
  Aprovações com contagem (APPROVERS), Painel (ADMIN; LEADER → `/painel/vendas`), Comunicado e Equipe (ADMIN), Telão.
  Sino → `/avisos` com contagem de não lidos.
- **Computador** (≥ 1024 px, ADMIN): layout do Painel com menu lateral: Visão geral, Credenciamento, Vendas, Equipe,
  Cardápio, Comunicados, Aprovações; grupo "Configurações": Evento, Meta, Cronograma, Mensagens, Atena, Importações,
  Participantes, Ingressos, Credenciamentos, Financeiro, Auditoria; atalho Telão. Em tela pequena o menu vai para cima.
- Tema claro e escuro em todas as telas (o Telão é sempre escuro).

## 6. Eventos em tempo real (SSE)

| Evento | Quando | Quem recebe | Payload (`realtime.ts`) |
|---|---|---|---|
| `checkin:novo` | check-in aprovado | CLIENT_DESK + CHECKIN | participante, categoria, presentes hoje |
| `pedido:atualizado` | criação, itens, fechamento, formulário, pagamento, cancelamento, troca de tag | vendedor da tag e quem criou, líder do vendedor, CASHIER, ADMIN | pedido resumido |
| `venda:paga` | pedido quitado | todos | "Lucas T. vendeu um Vanguard" |
| `meta:atualizada` | pago mudou (venda, cancelamento, estorno) | todos | valor pago |
| `meta:marco` | cruzou um marco pela primeira vez | todos | marco + texto montado do banco |
| `aviso:novo` | aviso automático ou comunicado | destinatários | `NoticeItem` |
| `aprovacao:nova` | pedido de desconto/cancelamento | líder de quem pediu + ADMIN | resumo |
| `aprovacao:decidida` | decisão | quem pediu | resumo |
| `sessao:encerrada` | bloqueio/desativação | a pessoa | motivo |

Todo `aviso:novo` também vai por Web Push. Preferências da pessoa valem só para o push de venda e de marco.

## 7. Regras de negócio críticas

1. **Ativo no dia**: existe `ticket_validations` APPROVED para (ingresso, `event_day` = hoje no fuso do evento).
   Índice único parcial `(ticket_id, event_day) WHERE outcome='APPROVED'`. O primeiro check-in marca o ingresso
   VALIDATED (`validated_at` = primeiro); no dia seguinte o mesmo ingresso ganha nova linha APPROVED.
   Repetição no mesmo dia → `ALREADY_USED` + ocorrência `ALREADY_USED_TODAY`. QR não encontrado → ocorrência
   `INVALID_QR` (só o HMAC do conteúdo).
2. **Tag e bloqueio de segundo vendedor**: a tag (`orders.seller_id`) é aplicada ao **fechar**, por quem fecha. Na
   transação de fechamento (`pg_advisory_xact_lock` pelo cliente): se outro pedido CLOSED/FORM_FILLED/PAID/
   CONTRACT_SIGNED do mesmo participante tem o mesmo produto e outro vendedor (inclusive sem tag) → `PRODUCT_ALREADY_CLAIMED`
   com quem e quando ("Já atribuído a Pedro L. às 14h31").
3. **Preço**: sempre do cardápio no momento (o item guarda o preço). Desconto do vendedor = 0%; qualquer desconto via
   pedido de aprovação (LEADER/ADMIN; ninguém aprova o próprio; líder só o time). Fechar com desconto pendente →
   `DISCOUNT_PENDING`; alterar itens zera o desconto.
4. **Venda sem credenciamento**: criada no caixa (`direct=true`), nasce CLOSED, `channel=CASHIER`, sem tag; pode
   cadastrar o comprador na hora. Pedido fechado com `seller_id` nulo = venda sem credenciamento (também após troca de tag).
5. **Pago**: só com comprovante (cada pagamento tem `receipt_file_id`). Quita quando Σ pagamentos = total − estornos →
   PAID, `paid_at`. Pagamento idempotente por `(registrado_por, clientRequestId)` (fila offline). Alerta de
   duplicidade: mesmo ID de transação, mesmo arquivo (sha256) ou mesmo valor e forma em ±10 min.
6. **Meta**: Σ (total − estornos) de pedidos PAID/CONTRACT_SIGNED com `paid_at` (dia no fuso) na janela do evento
   (`goal_window_start..end`). Cancelamento aprovado desconta. `reached_at` grava a primeira vez que cruzou o marco.
   Recalculada por evento de domínio interno, serializada por evento. Barra: `buildEnergySegments`.
7. **Ranking**: base paga, com tag; por valor ou por quantidade de itens; desativados continuam.
8. **Cancelamento**: TOTAL e EXCHANGE → CANCELED; PARTIAL → `refunded_cents`. Sempre com aprovação; nada é apagado.
9. **Troca de tag**: só ADMIN, motivo obrigatório, auditoria com antes/depois; afeta ranking (não a meta).
10. **Formulário**: token de 160 bits re-derivável (HMAC + `form_nonce`), só o hash no banco; preencher muda CLOSED →
    FORM_FILLED e avisa o vendedor (com push). Link vale 7 dias do fechamento (`form_expires_at`), até o cancelamento ou
    até o pagamento COM formulário enviado (pago sem formulário ainda aceita o envio). Todo contrato é B2B (empresa +
    quem assina); o envio atualiza empresa/CNPJ/endereço do participante e, se quem assina é ele (mesmo CPF), cargo,
    e-mail e WhatsApp (valor anterior em `customer_contact_changes`).
    **Sócio** (máx. 1): +30% sobre o subtotal; total = `orderTotalCents(subtotal, desconto, sócio)` em todo lugar
    (itens, desconto, sócio, formulário); travado quando há pagamento.
11. **Regra de data**: venda conta no dia do fechamento (`closed_at`); recebimento no dia do pagamento (`paid_at`).
12. **Bloqueio**: derruba sessões na hora; desativado não entra, mas segue no ranking e nos relatórios.
13. **Exceção formal à regra "documento mascarado"**: a exportação de NF (somente ADMIN, auditada em `report.exported`)
    contém o documento completo do tomador, pois a emissão da nota exige o número inteiro.

## 8. Banco (migration `20261117180000_mirante`)

Preserva eventos, participantes, ingressos, importações, check-ins, equipe e auditoria; remove contas CUSTOMER e
`first_access_flows` (estratégia completa no topo do SQL). Tabelas novas: `staff_invites`, `staff_access_days`,
`stored_files`, `checkin_incidents`, `products`, `schedule_items`, `orders`, `order_items`, `order_contract_forms`,
`payments`, `discount_requests`, `cancellation_requests`, `goal_milestones`, `message_templates`, `whatsapp_contacts`,
`notices`, `notice_reads`, `push_subscriptions`, `assistant_knowledge`, `assistant_messages`.

Objetos só-SQL (não remover): CHECKs de `users` (perfis não vazios, identificador de login, formatos, senha do
ativo, status), convite aberto único por pessoa, limites de `stored_files`, check-in único por dia + índice de ativos,
trigger append-only em `checkin_incidents`, CHECKs de valores/estados de `orders`, `payments`, aprovações (um
pendente por pedido; ninguém decide o próprio), agendados pendentes em `notices`. Índices parciais do Prisma são
ignorados por ele (sem drift).

## 9. Variáveis de ambiente novas (api)

| Variável | Para quê |
|---|---|
| `APP_NAME` | padrão passa a ser `Mirante` |
| `ADMIN_CPF`, `ADMIN_WHATSAPP` | opcionais no bootstrap (o e-mail continua valendo) |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` | Web Push (sem elas, desligado) |
| `ANTHROPIC_API_KEY`, `ATENA_MODEL` | Atena (sem chave: indisponível) |
| `FILE_MAX_BYTES` | opcional; padrão 5 MiB (igual ao contrato) |

## 10. Fora do MVP (fases 2 e 3) e pendências

- Fase 2: WhatsApp em massa pela API oficial da Meta; relatório final em PDF na identidade BRL; bucket S3 para arquivos.
- Fase 3: contrato automático (Autentique), Conta Azul, temperatura e anotações na ficha, carteira pré-evento ("seu
  cliente chegou"), reserva de vaga, credenciamento 100% offline, NPS por WhatsApp.
- Não implementado agora: "subiu N posições" no ranking (exige histórico), evento com acesso por pessoa (há um só
  evento), regras de comissão (só a exportação de vendas por pessoa).
- Carga real (admin, no banco): cardápio, cronograma, marcos e prêmios, base da Atena, equipe, CSVs Eduzz/Typeform,
  dias e janela da meta do evento, local do caixa.

## 11. Donos de diretório na implementação

Fundação primeiro (API e web em paralelo); depois as fatias de funcionalidade em paralelo, cada uma só nos seus
diretórios. A lista detalhada está no relatório da coordenação; resumo:

| Fatia | API (`apps/api/src/modules/…` + `test/…`) | Web (`apps/web/src/features/…`) |
|---|---|---|
| F-API | `app.module.ts`, `common`, `config`, `core`, `infra`, `cli`, `auth`, `profile`, `users`, `events`, `files`, `realtime`, `push`, `health`, `audit`; `test/helpers` | — |
| F-WEB | — | `app`, `design-system`, `styles`, `lib`, `test`, `auth`, `account`, `profile`, `pwa`, `opening`, `shared`, `events`, `admin-audit`; `public`, `vite.config.ts`, `Caddyfile` |
| CHECKIN | `door`, `tickets`, `customers`, `checkin` | `door`, `admin-tickets`, `admin-customers`, `admin-validations` |
| PARTICIPANTS | `participants`, `imports`, `messaging` | `participants`, `whatsapp`, `admin-imports` |
| SALES-API | `products`, `orders`, `order-form`, `payments`, `approvals` | — |
| SALES-WEB | — | `catalog`, `orders`, `order-form` |
| CASHIER-WEB | — | `cashier`, `approvals`, `finance` |
| GOAL | `goal`, `ranking` | `home`, `ranking`, `my-sales`, `wallboard`, `goal` |
| COMMS | `notices`, `schedule`, `assistant` | `notices`, `announcements`, `schedule`, `assistant`, `admin-event` |
| PANEL | `reports` | `panel`, `team` |

## 12. Serviços da fundação (interfaces fixas para as fatias)

A fundação da API cria, além dos módulos dela, um **módulo vazio já registrado** em `app.module.ts` para cada fatia
(na ordem: estáticas antes de dinâmicas) e a fundação web cria **todas as rotas com páginas provisórias** nos caminhos
da §4. Cada fatia só preenche os próprios arquivos.

| Serviço (API) | Onde | Uso |
|---|---|---|
| `@Roles(...ROLE_GROUPS.X)` + `AuthUser { id, roles, name, displayName, status, mustChangePassword, leaderId }` | `common/` | toda rota |
| `EventsService.resolve(eventId?)` · `EventsService.today(event) → { date, dayIndex, isLive }` | `modules/events` | dia do evento, períodos |
| `RealtimeService.publish(event, payload, audience)` com `audience = { all: true } \| { roles?, userIds? }` | `core/realtime` | SSE (payload validado por `SSE_PAYLOAD_SCHEMAS`) |
| `DomainEvents.emit/on`: `'sale.paid' { eventId, orderId }`, `'goal.changed' { eventId }`, `'order.changed' { orderId }` | `core/domain-events` | vendas → meta/ranking (sem import entre fatias) |
| `NotificationService.notify({ eventId?, kind, body, title?, audienceRoles?, targetUserIds?, authorId?, metadata?, url? }, tx?)` · `deliver(noticeId)` | `core/notifications` | grava `notices`, entrega SSE `aviso:novo` + push depois do commit, respeita preferências |
| `PushService.sendToUsers(userIds, PushPayload)` · `enabled` | `infra/push` | Web Push |
| `FilesService.store({ buffer, purpose, uploadedById })` · `assertUsableReceipt(fileId, userId, tx)` | `modules/files` | comprovantes |
| `OrderAccessPolicy.canView/canManage(user, { sellerId, createdById })` · `TeamScope.memberIds(leaderId)` | `core/access` | pedidos, comprovantes, aprovações, relatórios |
| `OrderFormTokenService.issue() → { nonce, tokenHash }` · `urlFor(orderId, nonce)` | `core/order-form-token` | fechamento e `{link_formulario}` |
| `AccessLogService.touch(userId, device)` | `core/access-log` | diárias (chamado pelo SessionGuard) |
| `GoalService.getStatus(eventId) → GoalStatus` · `RankingService.getRanking(query, user) → Ranking` | fatia GOAL (`modules/goal`, `modules/ranking`) | Painel (fatia PANEL importa esses módulos) |

Web (fundação): `useSession()` com `roles`; `RequireRoles group="…"`; `useSseEvent(nome, handler)` (conexão única no
`RootLayout`, invalida tudo ao reconectar, trata `sessao:encerrada`); `usePushSubscription()`; `compressImage(file,
maxDim)` em `lib/image.ts`; componentes Mirante em `design-system/mirante` (EnergyBar usa `buildEnergySegments`).
