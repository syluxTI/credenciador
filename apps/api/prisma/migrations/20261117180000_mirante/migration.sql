-- ════════════════════════════════════════════════════════════════════════════════════════════════════
-- MIRANTE — o Credenciador vira o app de credenciamento + vendas da equipe (docs/mirante/README.md).
--
-- ESTRATÉGIA DE DADOS (produção):
--   • PRESERVADOS: eventos, clientes (customers), ingressos (tickets), categorias, importações, histórico de
--     credenciamento (ticket_validations), sessões e usuários da EQUIPE, auditoria.
--   • REMOVIDOS (área do cliente deixou de existir): contas com perfil CUSTOMER (e suas sessões, em cascata) e a
--     tabela first_access_flows. O cliente continua existindo como PARTICIPANTE (customers + tickets).
--   • users.role (um perfil) → users.roles (vários): ADMIN → {ADMIN}, CREDENTIALER → {CREDENTIALER}.
--     is_active → status (ACTIVE/DEACTIVATED). phone → whatsapp (com DDI 55, se válido e único). display_name
--     derivado do nome ("Mariana Costa" → "Mariana C."). O admin do bootstrap continua entrando pelo E-MAIL.
--   • audit_logs.actor_role (enum) → actor_roles (text[]) por ALTER TYPE (não dispara o trigger append-only e
--     preserva valores antigos como 'CUSTOMER').
--   • ticket_validations ganha event_day (dia no fuso do evento, calculado de created_at). O trigger append-only é
--     suspenso SÓ durante o preenchimento. A unicidade passa de "uma aprovação por ingresso" para
--     "uma aprovação por ingresso POR DIA".
--   • customers.phone_original = phone atual (a primeira importação conhecida).
--   • Tabelas novas nascem vazias. Dados internos (marcos, prêmios, base da Atena) entram por carga no banco.
-- Objetos só-SQL (CHECKs, únicos parciais, triggers) ficam no fim; o Prisma não os modela.
-- ════════════════════════════════════════════════════════════════════════════════════════════════════

-- ── 0. Fim da área do cliente ───────────────────────────────────────────────────────────────────────
DROP TABLE "first_access_flows";

DELETE FROM "users" WHERE "role" = 'CUSTOMER';

-- Objetos só-SQL antigos que dependem de role/customer_id/e-mail de equipe.
ALTER TABLE "users" DROP CONSTRAINT "users_role_customer_link_chk";
ALTER TABLE "users" DROP CONSTRAINT "users_staff_email_chk";
DROP INDEX "users_staff_email_key";
ALTER TABLE "users" DROP CONSTRAINT "users_customer_id_fkey";
DROP INDEX "users_customer_id_key";
DROP INDEX "users_email_idx";
DROP INDEX "users_role_is_active_idx";

-- ── 1. Enums novos ──────────────────────────────────────────────────────────────────────────────────
CREATE TYPE "UserStatus" AS ENUM ('INVITED', 'ACTIVE', 'BLOCKED', 'DEACTIVATED');
CREATE TYPE "TicketOrigin" AS ENUM ('SALE', 'COURTESY');
CREATE TYPE "CheckinIncidentKind" AS ENUM ('INVALID_QR', 'ALREADY_USED_TODAY', 'NOT_IN_BASE', 'DATA_CORRECTED');
CREATE TYPE "ImportMode" AS ENUM ('TICKETS', 'ENRICH');
CREATE TYPE "FilePurpose" AS ENUM ('USER_PHOTO', 'PAYMENT_RECEIPT', 'REFUND_RECEIPT');
CREATE TYPE "PaymentCondition" AS ENUM ('CASH', 'INSTALLMENTS');
CREATE TYPE "OrderStatus" AS ENUM ('OPEN', 'CLOSED', 'FORM_FILLED', 'PAID', 'CONTRACT_SIGNED', 'CANCELED');
CREATE TYPE "OrderChannel" AS ENUM ('SELLER', 'CASHIER');
CREATE TYPE "PaymentMethod" AS ENUM ('PIX', 'CREDIT', 'DEBIT', 'TRANSFER', 'CASH');
CREATE TYPE "ReconciliationStatus" AS ENUM ('REGISTERED', 'CHECKED', 'DIVERGENT');
CREATE TYPE "ApprovalStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'WITHDRAWN');
CREATE TYPE "CancellationKind" AS ENUM ('TOTAL', 'PARTIAL', 'EXCHANGE');
CREATE TYPE "TemplateSuggestion" AS ENUM ('NO_ORDER', 'ORDER_OPEN', 'ORDER_CLOSED', 'FORM_REMINDER', 'FORM_FILLED', 'PAID', 'SCARCITY', 'POST_EVENT');
CREATE TYPE "NoticeKind" AS ENUM ('SALE', 'MILESTONE', 'ANNOUNCEMENT', 'FORM_FILLED', 'APPROVAL_REQUESTED', 'APPROVAL_DECIDED', 'ORDER_CANCELED', 'SYSTEM');
CREATE TYPE "AssistantRole" AS ENUM ('USER', 'ASSISTANT');

ALTER TYPE "ImportRowAnalysis" ADD VALUE 'NOT_MATCHED';
ALTER TYPE "TicketSource" ADD VALUE 'TYPEFORM';

-- ── 2. Perfis: um → vários ──────────────────────────────────────────────────────────────────────────
CREATE TYPE "Role_new" AS ENUM ('ADMIN', 'LEADER', 'CASHIER', 'SELLER', 'CREDENTIALER');

-- Auditoria: enum → text[] por ALTER TYPE (reescrita da tabela; trigger de linha não dispara).
ALTER TABLE "audit_logs"
  ALTER COLUMN "actor_role" TYPE TEXT[]
  USING (CASE WHEN "actor_role" IS NULL THEN ARRAY[]::TEXT[] ELSE ARRAY["actor_role"::TEXT] END);
ALTER TABLE "audit_logs" RENAME COLUMN "actor_role" TO "actor_roles";
ALTER TABLE "audit_logs" ALTER COLUMN "actor_roles" SET DEFAULT ARRAY[]::TEXT[];

ALTER TABLE "users" ADD COLUMN "roles" "Role_new"[];
UPDATE "users" SET "roles" = ARRAY["role"::TEXT::"Role_new"];
ALTER TABLE "users" DROP COLUMN "role";
DROP TYPE "Role";
ALTER TYPE "Role_new" RENAME TO "Role";

-- ── 3. Equipe ───────────────────────────────────────────────────────────────────────────────────────
ALTER TABLE "users"
  ADD COLUMN "status" "UserStatus" NOT NULL DEFAULT 'INVITED',
  ADD COLUMN "display_name" VARCHAR(40),
  ADD COLUMN "cpf" VARCHAR(11),
  ADD COLUMN "whatsapp" VARCHAR(13),
  ADD COLUMN "photo_file_id" UUID,
  ADD COLUMN "team_name" VARCHAR(80),
  ADD COLUMN "leader_id" UUID,
  ADD COLUMN "notify_each_sale" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "notify_milestone" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "blocked_at" TIMESTAMPTZ(6),
  ALTER COLUMN "password_hash" DROP NOT NULL;

UPDATE "users" SET
  "status" = CASE WHEN "is_active" THEN 'ACTIVE'::"UserStatus" ELSE 'DEACTIVATED'::"UserStatus" END,
  "deactivated_at" = CASE WHEN "is_active" THEN NULL ELSE COALESCE("deactivated_at", "updated_at") END;

-- "Mariana Costa Silva" → "Mariana S." (primeiro nome + inicial do último sobrenome; ignora pontuação).
WITH "parts" AS (
  SELECT "id",
         regexp_split_to_array(btrim(regexp_replace("name", '[^[:alpha:][:space:]]', '', 'g')), '\s+') AS "words"
    FROM "users"
)
UPDATE "users" u SET "display_name" = LEFT(
  CASE
    WHEN array_length(p."words", 1) > 1 AND p."words"[array_length(p."words", 1)] <> '' THEN
      p."words"[1] || ' ' || upper(left(p."words"[array_length(p."words", 1)], 1)) || '.'
    WHEN p."words"[1] <> '' THEN p."words"[1]
    ELSE btrim(u."name")
  END, 40)
  FROM "parts" p WHERE p."id" = u."id";
ALTER TABLE "users" ALTER COLUMN "display_name" SET NOT NULL;

-- Telefone da equipe vira WhatsApp com DDI 55 quando é válido; duplicados ficam só no cadastro mais antigo.
WITH "candidates" AS (
  SELECT "id",
         CASE
           WHEN "phone" ~ '^[0-9]{10,11}$' THEN '55' || "phone"
           WHEN "phone" ~ '^55[0-9]{10,11}$' THEN "phone"
           ELSE NULL
         END AS "number",
         "created_at"
    FROM "users"
), "ranked" AS (
  SELECT "id", "number", row_number() OVER (PARTITION BY "number" ORDER BY "created_at", "id") AS "rn"
    FROM "candidates" WHERE "number" IS NOT NULL
)
UPDATE "users" u SET "whatsapp" = r."number" FROM "ranked" r WHERE r."id" = u."id" AND r."rn" = 1;

ALTER TABLE "users"
  DROP COLUMN "customer_id",
  DROP COLUMN "is_active",
  DROP COLUMN "phone",
  DROP COLUMN "terms_accepted_at",
  DROP COLUMN "terms_version";

-- ── 4. Check-in por dia ─────────────────────────────────────────────────────────────────────────────
ALTER TABLE "ticket_validations"
  ADD COLUMN "event_day" DATE,
  ADD COLUMN "entry_point" VARCHAR(60),
  ADD COLUMN "device" VARCHAR(120);
ALTER TABLE "ticket_validations" DISABLE TRIGGER "ticket_validations_append_only";
UPDATE "ticket_validations" tv
   SET "event_day" = (tv."created_at" AT TIME ZONE e."timezone")::DATE
  FROM "events" e
 WHERE e."id" = tv."event_id";
ALTER TABLE "ticket_validations" ENABLE TRIGGER "ticket_validations_append_only";
ALTER TABLE "ticket_validations" ALTER COLUMN "event_day" SET NOT NULL;

DROP INDEX "ticket_validations_one_approved_key";

-- ── 5. Participantes, ingressos, eventos, importações ───────────────────────────────────────────────
ALTER TABLE "customers"
  ADD COLUMN "company" VARCHAR(160),
  ADD COLUMN "company_document" VARCHAR(14),
  ADD COLUMN "company_search" TEXT NOT NULL DEFAULT '',
  ADD COLUMN "employee_count" VARCHAR(40),
  ADD COLUMN "enriched_at" TIMESTAMPTZ(6),
  ADD COLUMN "job_title" VARCHAR(120),
  ADD COLUMN "needs_review" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "phone_changed_at" TIMESTAMPTZ(6),
  ADD COLUMN "phone_changed_by_id" UUID,
  ADD COLUMN "phone_original" VARCHAR(20),
  ADD COLUMN "revenue_range" VARCHAR(80),
  ADD COLUMN "review_reason" VARCHAR(200);
UPDATE "customers" SET "phone_original" = "phone" WHERE "phone" IS NOT NULL;

ALTER TABLE "tickets" ADD COLUMN "origin" "TicketOrigin" NOT NULL DEFAULT 'SALE';

ALTER TABLE "events"
  ADD COLUMN "capacity" INTEGER,
  ADD COLUMN "cashier_location" VARCHAR(200),
  ADD COLUMN "days" DATE[] DEFAULT ARRAY[]::DATE[],
  ADD COLUMN "expected_attendance" INTEGER,
  ADD COLUMN "goal_reference_product_id" UUID,
  ADD COLUMN "goal_window_end" DATE,
  ADD COLUMN "goal_window_start" DATE;

ALTER TABLE "imports" ADD COLUMN "mode" "ImportMode" NOT NULL DEFAULT 'TICKETS';

-- ── 6. Tabelas novas ────────────────────────────────────────────────────────────────────────────────
CREATE TABLE "staff_invites" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "token_hash" CHAR(64) NOT NULL,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "used_at" TIMESTAMPTZ(6),
    "revoked_at" TIMESTAMPTZ(6),
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "staff_invites_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "staff_access_days" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "day" DATE NOT NULL,
    "first_seen_at" TIMESTAMPTZ(6) NOT NULL,
    "last_seen_at" TIMESTAMPTZ(6) NOT NULL,
    "device" VARCHAR(120),

    CONSTRAINT "staff_access_days_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "stored_files" (
    "id" UUID NOT NULL,
    "purpose" "FilePurpose" NOT NULL,
    "mime_type" VARCHAR(100) NOT NULL,
    "size_bytes" INTEGER NOT NULL,
    "sha256" CHAR(64) NOT NULL,
    "content" BYTEA NOT NULL,
    "uploaded_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "stored_files_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "checkin_incidents" (
    "id" UUID NOT NULL,
    "event_id" UUID NOT NULL,
    "event_day" DATE NOT NULL,
    "kind" "CheckinIncidentKind" NOT NULL,
    "ticket_id" UUID,
    "customer_id" UUID,
    "reported_by_id" UUID NOT NULL,
    "payload_hash" CHAR(64),
    "person_name" VARCHAR(160),
    "note" VARCHAR(300),
    "entry_point" VARCHAR(60),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "checkin_incidents_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "products" (
    "id" UUID NOT NULL,
    "event_id" UUID NOT NULL,
    "name" VARCHAR(80) NOT NULL,
    "logo_key" VARCHAR(40),
    "description" VARCHAR(500),
    "cash_price_cents" INTEGER NOT NULL,
    "installment_price_cents" INTEGER,
    "max_installments" INTEGER,
    "list_cash_price_cents" INTEGER,
    "list_installment_price_cents" INTEGER,
    "deliverables" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "seats" INTEGER,
    "valid_until" TIMESTAMPTZ(6),
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "products_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "schedule_items" (
    "id" UUID NOT NULL,
    "event_id" UUID NOT NULL,
    "day" DATE NOT NULL,
    "start_time" VARCHAR(5) NOT NULL,
    "end_time" VARCHAR(5),
    "title" VARCHAR(160) NOT NULL,
    "speaker" VARCHAR(160),
    "location" VARCHAR(160),
    "is_highlight" BOOLEAN NOT NULL DEFAULT false,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "schedule_items_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "orders" (
    "id" UUID NOT NULL,
    "number" SERIAL NOT NULL,
    "event_id" UUID NOT NULL,
    "customer_id" UUID NOT NULL,
    "ticket_id" UUID,
    "channel" "OrderChannel" NOT NULL,
    "status" "OrderStatus" NOT NULL DEFAULT 'OPEN',
    "seller_id" UUID,
    "created_by_id" UUID NOT NULL,
    "subtotal_cents" INTEGER NOT NULL,
    "discount_bps" INTEGER NOT NULL DEFAULT 0,
    "discount_approved_by_id" UUID,
    "total_cents" INTEGER NOT NULL,
    "refunded_cents" INTEGER NOT NULL DEFAULT 0,
    "form_nonce" BYTEA,
    "form_token_hash" CHAR(64),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "closed_at" TIMESTAMPTZ(6),
    "form_filled_at" TIMESTAMPTZ(6),
    "paid_at" TIMESTAMPTZ(6),
    "contract_signed_at" TIMESTAMPTZ(6),
    "canceled_at" TIMESTAMPTZ(6),
    "cancel_reason" VARCHAR(500),
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "orders_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "order_items" (
    "id" UUID NOT NULL,
    "order_id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "condition" "PaymentCondition" NOT NULL,
    "unit_price_cents" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "order_items_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "order_contract_forms" (
    "order_id" UUID NOT NULL,
    "answers" JSONB NOT NULL,
    "submitted_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    "ip" INET,
    "user_agent" VARCHAR(512),

    CONSTRAINT "order_contract_forms_pkey" PRIMARY KEY ("order_id")
);

CREATE TABLE "payments" (
    "id" UUID NOT NULL,
    "order_id" UUID NOT NULL,
    "method" "PaymentMethod" NOT NULL,
    "amount_cents" INTEGER NOT NULL,
    "installments" INTEGER NOT NULL DEFAULT 1,
    "acquirer" VARCHAR(60),
    "transaction_id" VARCHAR(120),
    "payer_name" VARCHAR(160),
    "payer_document" VARCHAR(14),
    "receipt_file_id" UUID NOT NULL,
    "registered_by_id" UUID NOT NULL,
    "client_request_id" UUID NOT NULL,
    "duplicate_confirmed" BOOLEAN NOT NULL DEFAULT false,
    "reconciliation" "ReconciliationStatus" NOT NULL DEFAULT 'REGISTERED',
    "reconciled_by_id" UUID,
    "reconciled_at" TIMESTAMPTZ(6),
    "reconciliation_note" VARCHAR(300),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "payments_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "discount_requests" (
    "id" UUID NOT NULL,
    "order_id" UUID NOT NULL,
    "requested_by_id" UUID NOT NULL,
    "percent_bps" INTEGER NOT NULL,
    "reason" VARCHAR(300) NOT NULL,
    "status" "ApprovalStatus" NOT NULL DEFAULT 'PENDING',
    "decided_by_id" UUID,
    "decided_at" TIMESTAMPTZ(6),
    "decision_note" VARCHAR(300),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "discount_requests_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "cancellation_requests" (
    "id" UUID NOT NULL,
    "order_id" UUID NOT NULL,
    "kind" "CancellationKind" NOT NULL,
    "reason" VARCHAR(500) NOT NULL,
    "refund_cents" INTEGER,
    "requested_by_id" UUID NOT NULL,
    "status" "ApprovalStatus" NOT NULL DEFAULT 'PENDING',
    "decided_by_id" UUID,
    "decided_at" TIMESTAMPTZ(6),
    "decision_note" VARCHAR(300),
    "refund_receipt_file_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "cancellation_requests_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "goal_milestones" (
    "id" UUID NOT NULL,
    "event_id" UUID NOT NULL,
    "amount_cents" INTEGER NOT NULL,
    "prize" VARCHAR(200) NOT NULL,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "reached_at" TIMESTAMPTZ(6),
    "reached_paid_cents" INTEGER,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "goal_milestones_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "message_templates" (
    "id" UUID NOT NULL,
    "name" VARCHAR(80) NOT NULL,
    "body" VARCHAR(1000) NOT NULL,
    "suggestion" "TemplateSuggestion",
    "is_locked" BOOLEAN NOT NULL DEFAULT false,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "updated_by_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "message_templates_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "whatsapp_contacts" (
    "id" UUID NOT NULL,
    "customer_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "template_id" UUID,
    "order_id" UUID,
    "phone_used" VARCHAR(13) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "whatsapp_contacts_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "notices" (
    "id" UUID NOT NULL,
    "event_id" UUID,
    "kind" "NoticeKind" NOT NULL,
    "title" VARCHAR(120),
    "body" VARCHAR(1000) NOT NULL,
    "audience_roles" "Role"[] DEFAULT ARRAY[]::"Role"[],
    "target_user_ids" UUID[] DEFAULT ARRAY[]::UUID[],
    "author_id" UUID,
    "scheduled_for" TIMESTAMPTZ(6),
    "sent_at" TIMESTAMPTZ(6),
    "canceled_at" TIMESTAMPTZ(6),
    "metadata" JSONB NOT NULL DEFAULT '{}',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notices_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "notice_reads" (
    "notice_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "read_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notice_reads_pkey" PRIMARY KEY ("notice_id","user_id")
);

CREATE TABLE "push_subscriptions" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "endpoint" TEXT NOT NULL,
    "p256dh" VARCHAR(200) NOT NULL,
    "auth" VARCHAR(100) NOT NULL,
    "user_agent" VARCHAR(512),
    "failure_count" INTEGER NOT NULL DEFAULT 0,
    "last_success_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "push_subscriptions_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "assistant_knowledge" (
    "id" UUID NOT NULL,
    "event_id" UUID NOT NULL,
    "content" TEXT NOT NULL,
    "updated_by_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "assistant_knowledge_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "assistant_messages" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "role" "AssistantRole" NOT NULL,
    "content" VARCHAR(8000) NOT NULL,
    "input_tokens" INTEGER,
    "output_tokens" INTEGER,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "assistant_messages_pkey" PRIMARY KEY ("id")
);

-- ── 7. Índices e chaves estrangeiras (gerados pelo Prisma) ─────────────────────────────────────────
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");
CREATE UNIQUE INDEX "staff_invites_token_hash_key" ON "staff_invites"("token_hash");
CREATE INDEX "staff_invites_user_id_idx" ON "staff_invites"("user_id");
CREATE INDEX "staff_invites_expires_at_idx" ON "staff_invites"("expires_at");
CREATE INDEX "staff_access_days_day_idx" ON "staff_access_days"("day");
CREATE UNIQUE INDEX "staff_access_days_user_id_day_key" ON "staff_access_days"("user_id", "day");
CREATE INDEX "stored_files_sha256_idx" ON "stored_files"("sha256");
CREATE INDEX "stored_files_uploaded_by_id_created_at_idx" ON "stored_files"("uploaded_by_id", "created_at");
CREATE INDEX "checkin_incidents_event_id_event_day_kind_idx" ON "checkin_incidents"("event_id", "event_day", "kind");
CREATE INDEX "products_event_id_is_active_sort_order_idx" ON "products"("event_id", "is_active", "sort_order");
CREATE UNIQUE INDEX "products_event_id_name_key" ON "products"("event_id", "name");
CREATE INDEX "schedule_items_event_id_day_start_time_idx" ON "schedule_items"("event_id", "day", "start_time");
CREATE UNIQUE INDEX "orders_number_key" ON "orders"("number");
CREATE UNIQUE INDEX "orders_form_token_hash_key" ON "orders"("form_token_hash");
CREATE INDEX "orders_event_id_status_idx" ON "orders"("event_id", "status");
CREATE INDEX "orders_customer_id_idx" ON "orders"("customer_id");
CREATE INDEX "orders_seller_id_status_idx" ON "orders"("seller_id", "status");
CREATE INDEX "orders_event_id_paid_at_idx" ON "orders"("event_id", "paid_at");
CREATE INDEX "orders_event_id_closed_at_idx" ON "orders"("event_id", "closed_at");
CREATE INDEX "order_items_order_id_idx" ON "order_items"("order_id");
CREATE INDEX "order_items_product_id_idx" ON "order_items"("product_id");
CREATE UNIQUE INDEX "payments_receipt_file_id_key" ON "payments"("receipt_file_id");
CREATE INDEX "payments_order_id_idx" ON "payments"("order_id");
CREATE INDEX "payments_transaction_id_idx" ON "payments"("transaction_id");
CREATE INDEX "payments_created_at_idx" ON "payments"("created_at");
CREATE INDEX "payments_reconciliation_idx" ON "payments"("reconciliation");
CREATE UNIQUE INDEX "payments_registered_by_id_client_request_id_key" ON "payments"("registered_by_id", "client_request_id");
CREATE INDEX "discount_requests_status_created_at_idx" ON "discount_requests"("status", "created_at");
CREATE INDEX "discount_requests_order_id_idx" ON "discount_requests"("order_id");
CREATE UNIQUE INDEX "cancellation_requests_refund_receipt_file_id_key" ON "cancellation_requests"("refund_receipt_file_id");
CREATE INDEX "cancellation_requests_status_created_at_idx" ON "cancellation_requests"("status", "created_at");
CREATE INDEX "cancellation_requests_order_id_idx" ON "cancellation_requests"("order_id");
CREATE UNIQUE INDEX "goal_milestones_event_id_amount_cents_key" ON "goal_milestones"("event_id", "amount_cents");
CREATE UNIQUE INDEX "message_templates_name_key" ON "message_templates"("name");
CREATE INDEX "whatsapp_contacts_customer_id_created_at_idx" ON "whatsapp_contacts"("customer_id", "created_at");
CREATE INDEX "whatsapp_contacts_user_id_created_at_idx" ON "whatsapp_contacts"("user_id", "created_at");
CREATE INDEX "notices_sent_at_idx" ON "notices"("sent_at" DESC);
CREATE INDEX "notices_kind_sent_at_idx" ON "notices"("kind", "sent_at" DESC);
CREATE INDEX "notice_reads_user_id_idx" ON "notice_reads"("user_id");
CREATE UNIQUE INDEX "push_subscriptions_endpoint_key" ON "push_subscriptions"("endpoint");
CREATE INDEX "push_subscriptions_user_id_idx" ON "push_subscriptions"("user_id");
CREATE UNIQUE INDEX "assistant_knowledge_event_id_key" ON "assistant_knowledge"("event_id");
CREATE INDEX "assistant_messages_user_id_created_at_idx" ON "assistant_messages"("user_id", "created_at");
CREATE INDEX "customers_company_search_trgm_idx" ON "customers" USING GIN ("company_search" gin_trgm_ops);
CREATE INDEX "customers_needs_review_idx" ON "customers"("needs_review");
CREATE UNIQUE INDEX "users_cpf_key" ON "users"("cpf");
CREATE UNIQUE INDEX "users_whatsapp_key" ON "users"("whatsapp");
CREATE UNIQUE INDEX "users_photo_file_id_key" ON "users"("photo_file_id");
CREATE INDEX "users_status_idx" ON "users"("status");
CREATE INDEX "users_leader_id_idx" ON "users"("leader_id");

ALTER TABLE "events" ADD CONSTRAINT "events_goal_reference_product_id_fkey" FOREIGN KEY ("goal_reference_product_id") REFERENCES "products"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "customers" ADD CONSTRAINT "customers_phone_changed_by_id_fkey" FOREIGN KEY ("phone_changed_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "users" ADD CONSTRAINT "users_photo_file_id_fkey" FOREIGN KEY ("photo_file_id") REFERENCES "stored_files"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "users" ADD CONSTRAINT "users_leader_id_fkey" FOREIGN KEY ("leader_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "staff_invites" ADD CONSTRAINT "staff_invites_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "staff_invites" ADD CONSTRAINT "staff_invites_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "staff_access_days" ADD CONSTRAINT "staff_access_days_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "stored_files" ADD CONSTRAINT "stored_files_uploaded_by_id_fkey" FOREIGN KEY ("uploaded_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "checkin_incidents" ADD CONSTRAINT "checkin_incidents_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "events"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "checkin_incidents" ADD CONSTRAINT "checkin_incidents_ticket_id_fkey" FOREIGN KEY ("ticket_id") REFERENCES "tickets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "checkin_incidents" ADD CONSTRAINT "checkin_incidents_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "checkin_incidents" ADD CONSTRAINT "checkin_incidents_reported_by_id_fkey" FOREIGN KEY ("reported_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "products" ADD CONSTRAINT "products_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "events"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "schedule_items" ADD CONSTRAINT "schedule_items_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "events"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "orders" ADD CONSTRAINT "orders_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "events"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "orders" ADD CONSTRAINT "orders_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "orders" ADD CONSTRAINT "orders_ticket_id_fkey" FOREIGN KEY ("ticket_id") REFERENCES "tickets"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "orders" ADD CONSTRAINT "orders_seller_id_fkey" FOREIGN KEY ("seller_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "orders" ADD CONSTRAINT "orders_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "orders" ADD CONSTRAINT "orders_discount_approved_by_id_fkey" FOREIGN KEY ("discount_approved_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "order_contract_forms" ADD CONSTRAINT "order_contract_forms_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "payments" ADD CONSTRAINT "payments_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "payments" ADD CONSTRAINT "payments_receipt_file_id_fkey" FOREIGN KEY ("receipt_file_id") REFERENCES "stored_files"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "payments" ADD CONSTRAINT "payments_registered_by_id_fkey" FOREIGN KEY ("registered_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "payments" ADD CONSTRAINT "payments_reconciled_by_id_fkey" FOREIGN KEY ("reconciled_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "discount_requests" ADD CONSTRAINT "discount_requests_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "discount_requests" ADD CONSTRAINT "discount_requests_requested_by_id_fkey" FOREIGN KEY ("requested_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "discount_requests" ADD CONSTRAINT "discount_requests_decided_by_id_fkey" FOREIGN KEY ("decided_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "cancellation_requests" ADD CONSTRAINT "cancellation_requests_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "cancellation_requests" ADD CONSTRAINT "cancellation_requests_requested_by_id_fkey" FOREIGN KEY ("requested_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "cancellation_requests" ADD CONSTRAINT "cancellation_requests_decided_by_id_fkey" FOREIGN KEY ("decided_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "cancellation_requests" ADD CONSTRAINT "cancellation_requests_refund_receipt_file_id_fkey" FOREIGN KEY ("refund_receipt_file_id") REFERENCES "stored_files"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "goal_milestones" ADD CONSTRAINT "goal_milestones_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "events"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "message_templates" ADD CONSTRAINT "message_templates_updated_by_id_fkey" FOREIGN KEY ("updated_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "whatsapp_contacts" ADD CONSTRAINT "whatsapp_contacts_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "whatsapp_contacts" ADD CONSTRAINT "whatsapp_contacts_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "whatsapp_contacts" ADD CONSTRAINT "whatsapp_contacts_template_id_fkey" FOREIGN KEY ("template_id") REFERENCES "message_templates"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "whatsapp_contacts" ADD CONSTRAINT "whatsapp_contacts_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "notices" ADD CONSTRAINT "notices_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "events"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "notices" ADD CONSTRAINT "notices_author_id_fkey" FOREIGN KEY ("author_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "notice_reads" ADD CONSTRAINT "notice_reads_notice_id_fkey" FOREIGN KEY ("notice_id") REFERENCES "notices"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "notice_reads" ADD CONSTRAINT "notice_reads_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "push_subscriptions" ADD CONSTRAINT "push_subscriptions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "assistant_knowledge" ADD CONSTRAINT "assistant_knowledge_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "events"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "assistant_knowledge" ADD CONSTRAINT "assistant_knowledge_updated_by_id_fkey" FOREIGN KEY ("updated_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "assistant_messages" ADD CONSTRAINT "assistant_messages_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- ════════════════════════════════════════════════════════════════════════════════════════════════════
-- Objetos só-SQL (o Prisma não os modela; NÃO remover). Explicação em docs/mirante/README.md §Banco.
-- ════════════════════════════════════════════════════════════════════════════════════════════════════

-- ── users ───────────────────────────────────────────────────────────────────────────────────────────
ALTER TABLE "users" ADD CONSTRAINT "users_roles_not_empty_chk"
  CHECK ("roles" IS NOT NULL AND cardinality("roles") >= 1);
ALTER TABLE "users" ADD CONSTRAINT "users_login_identifier_chk"
  CHECK ("cpf" IS NOT NULL OR "whatsapp" IS NOT NULL OR "email" IS NOT NULL);
ALTER TABLE "users" ADD CONSTRAINT "users_cpf_format_chk"
  CHECK ("cpf" IS NULL OR "cpf" ~ '^[0-9]{11}$');
ALTER TABLE "users" ADD CONSTRAINT "users_whatsapp_format_chk"
  CHECK ("whatsapp" IS NULL OR "whatsapp" ~ '^55[0-9]{10,11}$');
ALTER TABLE "users" ADD CONSTRAINT "users_active_password_chk"
  CHECK ("status" <> 'ACTIVE' OR "password_hash" IS NOT NULL);
ALTER TABLE "users" ADD CONSTRAINT "users_leader_not_self_chk"
  CHECK ("leader_id" IS NULL OR "leader_id" <> "id");
ALTER TABLE "users" ADD CONSTRAINT "users_blocked_consistency_chk"
  CHECK (("status" = 'BLOCKED') = ("blocked_at" IS NOT NULL));
ALTER TABLE "users" ADD CONSTRAINT "users_deactivated_consistency_chk"
  CHECK (("status" = 'DEACTIVATED') = ("deactivated_at" IS NOT NULL));

-- ── staff_invites ───────────────────────────────────────────────────────────────────────────────────
-- Um convite aberto por pessoa (reenviar = revogar o anterior e criar outro na mesma transação).
CREATE UNIQUE INDEX "staff_invites_one_open_per_user_key"
  ON "staff_invites" ("user_id") WHERE "used_at" IS NULL AND "revoked_at" IS NULL;
ALTER TABLE "staff_invites" ADD CONSTRAINT "staff_invites_expiry_chk" CHECK ("expires_at" > "created_at");

-- ── stored_files ────────────────────────────────────────────────────────────────────────────────────
ALTER TABLE "stored_files" ADD CONSTRAINT "stored_files_size_chk"
  CHECK ("size_bytes" BETWEEN 1 AND 5242880 AND octet_length("content") = "size_bytes");
ALTER TABLE "stored_files" ADD CONSTRAINT "stored_files_mime_chk"
  CHECK ("mime_type" IN ('image/jpeg', 'image/png', 'image/webp', 'application/pdf'));
ALTER TABLE "stored_files" ADD CONSTRAINT "stored_files_photo_mime_chk"
  CHECK ("purpose" <> 'USER_PHOTO' OR "mime_type" <> 'application/pdf');

-- ── customers ───────────────────────────────────────────────────────────────────────────────────────
ALTER TABLE "customers" ADD CONSTRAINT "customers_company_document_format_chk"
  CHECK ("company_document" IS NULL OR "company_document" ~ '^[0-9A-Z]{12}[0-9]{2}$');

-- ── events ──────────────────────────────────────────────────────────────────────────────────────────
ALTER TABLE "events" ADD CONSTRAINT "events_goal_window_chk"
  CHECK ("goal_window_end" IS NULL OR "goal_window_start" IS NULL OR "goal_window_end" >= "goal_window_start");
ALTER TABLE "events" ADD CONSTRAINT "events_counts_chk"
  CHECK (("capacity" IS NULL OR "capacity" >= 0) AND ("expected_attendance" IS NULL OR "expected_attendance" >= 0));
ALTER TABLE "events" ADD CONSTRAINT "events_days_not_null_chk" CHECK ("days" IS NOT NULL);

-- ── ticket_validations: check-in POR DIA ────────────────────────────────────────────────────────────
-- No máximo uma aprovação por ingresso em cada dia do evento (o dia 21 aceita novo check-in).
CREATE UNIQUE INDEX "ticket_validations_one_approved_per_day_key"
  ON "ticket_validations" ("ticket_id", "event_day")
  WHERE "outcome" = 'APPROVED';
-- Ativos do dia (lista de clientes ativos, presentes x esperados, chegada por hora).
CREATE INDEX "ticket_validations_active_day_idx"
  ON "ticket_validations" ("event_id", "event_day", "created_at")
  WHERE "outcome" = 'APPROVED';

-- ── checkin_incidents: append-only ──────────────────────────────────────────────────────────────────
CREATE TRIGGER "checkin_incidents_append_only"
  BEFORE UPDATE OR DELETE ON "checkin_incidents"
  FOR EACH ROW EXECUTE FUNCTION "forbid_mutation"();

-- ── products / schedule ─────────────────────────────────────────────────────────────────────────────
ALTER TABLE "products" ADD CONSTRAINT "products_prices_chk"
  CHECK (
    "cash_price_cents" > 0
    AND ("installment_price_cents" IS NULL OR "installment_price_cents" > 0)
    AND ("list_cash_price_cents" IS NULL OR "list_cash_price_cents" > 0)
    AND ("list_installment_price_cents" IS NULL OR "list_installment_price_cents" > 0)
  );
ALTER TABLE "products" ADD CONSTRAINT "products_seats_chk" CHECK ("seats" IS NULL OR "seats" >= 0);
ALTER TABLE "products" ADD CONSTRAINT "products_installments_chk"
  CHECK ("max_installments" IS NULL OR "max_installments" BETWEEN 1 AND 36);
ALTER TABLE "products" ADD CONSTRAINT "products_deliverables_not_null_chk" CHECK ("deliverables" IS NOT NULL);

ALTER TABLE "schedule_items" ADD CONSTRAINT "schedule_items_time_format_chk"
  CHECK (
    "start_time" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
    AND ("end_time" IS NULL OR "end_time" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$')
  );

-- ── orders ──────────────────────────────────────────────────────────────────────────────────────────
ALTER TABLE "orders" ADD CONSTRAINT "orders_amounts_chk"
  CHECK (
    "subtotal_cents" > 0
    AND "total_cents" >= 0 AND "total_cents" <= "subtotal_cents"
    AND "refunded_cents" >= 0 AND "refunded_cents" <= "total_cents"
  );
ALTER TABLE "orders" ADD CONSTRAINT "orders_discount_chk"
  CHECK ("discount_bps" BETWEEN 0 AND 10000 AND ("discount_bps" = 0 OR "discount_approved_by_id" IS NOT NULL));
ALTER TABLE "orders" ADD CONSTRAINT "orders_closed_at_chk"
  CHECK ("status" IN ('OPEN', 'CANCELED') OR "closed_at" IS NOT NULL);
ALTER TABLE "orders" ADD CONSTRAINT "orders_paid_at_chk"
  CHECK ("status" NOT IN ('PAID', 'CONTRACT_SIGNED') OR "paid_at" IS NOT NULL);
ALTER TABLE "orders" ADD CONSTRAINT "orders_contract_at_chk"
  CHECK ("status" <> 'CONTRACT_SIGNED' OR "contract_signed_at" IS NOT NULL);
ALTER TABLE "orders" ADD CONSTRAINT "orders_canceled_consistency_chk"
  CHECK (("status" = 'CANCELED') = ("canceled_at" IS NOT NULL));
ALTER TABLE "orders" ADD CONSTRAINT "orders_form_token_consistency_chk"
  CHECK (("form_nonce" IS NULL) = ("form_token_hash" IS NULL));
-- Fila do caixa e meta/ranking.
CREATE INDEX "orders_awaiting_payment_idx"
  ON "orders" ("event_id", "closed_at")
  WHERE "status" IN ('CLOSED', 'FORM_FILLED');
CREATE INDEX "orders_paid_idx"
  ON "orders" ("event_id", "paid_at", "seller_id")
  WHERE "status" IN ('PAID', 'CONTRACT_SIGNED');

ALTER TABLE "order_items" ADD CONSTRAINT "order_items_price_chk" CHECK ("unit_price_cents" > 0);

-- ── payments ────────────────────────────────────────────────────────────────────────────────────────
ALTER TABLE "payments" ADD CONSTRAINT "payments_amount_chk" CHECK ("amount_cents" > 0);
ALTER TABLE "payments" ADD CONSTRAINT "payments_installments_chk" CHECK ("installments" BETWEEN 1 AND 36);
ALTER TABLE "payments" ADD CONSTRAINT "payments_reconciliation_consistency_chk"
  CHECK (("reconciliation" = 'REGISTERED') = ("reconciled_at" IS NULL));

-- ── aprovações ──────────────────────────────────────────────────────────────────────────────────────
CREATE UNIQUE INDEX "discount_requests_one_pending_key"
  ON "discount_requests" ("order_id") WHERE "status" = 'PENDING';
ALTER TABLE "discount_requests" ADD CONSTRAINT "discount_requests_percent_chk" CHECK ("percent_bps" BETWEEN 1 AND 10000);
ALTER TABLE "discount_requests" ADD CONSTRAINT "discount_requests_decision_chk"
  CHECK (("status" = 'PENDING') = ("decided_at" IS NULL));
ALTER TABLE "discount_requests" ADD CONSTRAINT "discount_requests_not_self_chk"
  CHECK ("status" NOT IN ('APPROVED', 'REJECTED') OR "decided_by_id" IS DISTINCT FROM "requested_by_id");

CREATE UNIQUE INDEX "cancellation_requests_one_pending_key"
  ON "cancellation_requests" ("order_id") WHERE "status" = 'PENDING';
ALTER TABLE "cancellation_requests" ADD CONSTRAINT "cancellation_requests_refund_chk"
  CHECK (("refund_cents" IS NULL OR "refund_cents" >= 0) AND ("kind" <> 'PARTIAL' OR "refund_cents" > 0));
ALTER TABLE "cancellation_requests" ADD CONSTRAINT "cancellation_requests_decision_chk"
  CHECK (("status" = 'PENDING') = ("decided_at" IS NULL));
ALTER TABLE "cancellation_requests" ADD CONSTRAINT "cancellation_requests_not_self_chk"
  CHECK ("status" NOT IN ('APPROVED', 'REJECTED') OR "decided_by_id" IS DISTINCT FROM "requested_by_id");

-- ── meta ────────────────────────────────────────────────────────────────────────────────────────────
ALTER TABLE "goal_milestones" ADD CONSTRAINT "goal_milestones_amount_chk" CHECK ("amount_cents" > 0);

-- ── avisos ──────────────────────────────────────────────────────────────────────────────────────────
ALTER TABLE "notices" ADD CONSTRAINT "notices_state_chk"
  CHECK ("sent_at" IS NOT NULL OR "scheduled_for" IS NOT NULL OR "canceled_at" IS NOT NULL);
ALTER TABLE "notices" ADD CONSTRAINT "notices_arrays_not_null_chk"
  CHECK ("audience_roles" IS NOT NULL AND "target_user_ids" IS NOT NULL);
-- Agendados pendentes (o agendador varre a cada 30 s).
CREATE INDEX "notices_scheduled_pending_idx"
  ON "notices" ("scheduled_for") WHERE "sent_at" IS NULL AND "canceled_at" IS NULL;

-- ── auditoria ───────────────────────────────────────────────────────────────────────────────────────
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_actor_roles_not_null_chk" CHECK ("actor_roles" IS NOT NULL);
