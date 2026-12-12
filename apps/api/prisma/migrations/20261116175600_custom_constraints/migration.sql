-- Objetos que o Prisma não modela (índices únicos parciais, CHECKs, triggers).
-- Explicação de cada um em docs/03-modelo-de-dados.md. NUNCA edite esta migration depois de aplicada:
-- evolua com uma nova migration (CREATE OR REPLACE etc.).

-- ── events ──────────────────────────────────────────────────────────────────
-- No máximo UM evento padrão.
CREATE UNIQUE INDEX "events_one_default_idx" ON "events" ("is_default") WHERE "is_default";

ALTER TABLE "events"
  ADD CONSTRAINT "events_ends_after_starts_chk"
  CHECK ("ends_at" IS NULL OR "starts_at" IS NULL OR "ends_at" >= "starts_at");

-- ── customers ───────────────────────────────────────────────────────────────
-- CPF = 11 dígitos; CNPJ = 12 caracteres [0-9A-Z] + 2 dígitos verificadores (alfanumérico válido desde jul/2026).
ALTER TABLE "customers"
  ADD CONSTRAINT "customers_document_format_chk"
  CHECK (
    ("document_type" = 'CPF'  AND "document" ~ '^[0-9]{11}$')
    OR
    ("document_type" = 'CNPJ' AND "document" ~ '^[0-9A-Z]{12}[0-9]{2}$')
  );

-- Busca por prefixo do documento na porta (LIKE '123%'). Parcial (WHERE document IS NOT NULL, sempre verdadeiro
-- para a coluna NOT NULL) para o Prisma ignorá-lo: ele não reconhece text_pattern_ops em btree e geraria drift.
CREATE INDEX "customers_document_prefix_idx" ON "customers" ("document" text_pattern_ops) WHERE "document" IS NOT NULL;

-- ── users ───────────────────────────────────────────────────────────────────
-- Conta de cliente sempre vinculada ao cadastro importado; conta de equipe nunca.
ALTER TABLE "users"
  ADD CONSTRAINT "users_role_customer_link_chk"
  CHECK (("role" = 'CUSTOMER') = ("customer_id" IS NOT NULL));

-- E-mail único entre a equipe (clientes autenticam pelo documento e podem repetir e-mail).
CREATE UNIQUE INDEX "users_staff_email_key" ON "users" ("email") WHERE "role" IN ('ADMIN', 'CREDENTIALER');

-- ── tickets ─────────────────────────────────────────────────────────────────
ALTER TABLE "tickets"
  ADD CONSTRAINT "tickets_validated_at_chk"
  CHECK (("status" = 'VALIDATED') = ("validated_at" IS NOT NULL));

-- Credencial digital: nonce, hashes e data de emissão são todos nulos ou todos preenchidos.
ALTER TABLE "tickets"
  ADD CONSTRAINT "tickets_qr_consistency_chk"
  CHECK (
    ("token_nonce" IS NULL AND "token_hash" IS NULL AND "short_code_hash" IS NULL AND "digital_issued_at" IS NULL)
    OR
    ("token_nonce" IS NOT NULL AND "token_hash" IS NOT NULL AND "short_code_hash" IS NOT NULL AND "digital_issued_at" IS NOT NULL)
  );

-- O mesmo ingresso externo (Eduzz) não entra duas vezes no evento.
CREATE UNIQUE INDEX "tickets_external_ticket_key"
  ON "tickets" ("event_id", "source", "external_ticket_id")
  WHERE "external_ticket_id" IS NOT NULL;

-- Sem identificador de ingresso: um ingresso por cliente por pedido (reimportar a planilha não duplica).
CREATE UNIQUE INDEX "tickets_customer_order_key"
  ON "tickets" ("event_id", "customer_id", (COALESCE("external_order_id", '')))
  WHERE "external_ticket_id" IS NULL;

-- ── ticket_validations ──────────────────────────────────────────────────────
-- VALIDAÇÃO ÚNICA: no máximo uma validação aprovada por ingresso, garantido pelo banco.
CREATE UNIQUE INDEX "ticket_validations_one_approved_key"
  ON "ticket_validations" ("ticket_id")
  WHERE "outcome" = 'APPROVED';

-- Idempotência: a repetição de rede da mesma leitura (mesmo operador + requestId) não vira "já utilizado".
CREATE UNIQUE INDEX "ticket_validations_request_key"
  ON "ticket_validations" ("validated_by_id", "request_id")
  WHERE "request_id" IS NOT NULL;

-- Dashboard: aprovadas por data.
CREATE INDEX "ticket_validations_approved_created_idx"
  ON "ticket_validations" ("created_at" DESC)
  WHERE "outcome" = 'APPROVED';

-- ── Tabelas append-only (ticket_validations e audit_logs) ───────────────────
-- UPDATE é sempre proibido. DELETE só é aceito dentro da rotina de retenção, que executa
-- SET LOCAL app.retention_purge = 'on'. SQLSTATE próprio (CRD01): o Prisma traduz a classe 23 para P2003
-- e esconderia a mensagem do trigger.
CREATE FUNCTION "forbid_mutation"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' AND current_setting('app.retention_purge', true) = 'on' THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'table "%" is append-only: % is not allowed', TG_TABLE_NAME, TG_OP
    USING ERRCODE = 'CRD01';
END;
$$;

CREATE TRIGGER "ticket_validations_append_only"
  BEFORE UPDATE OR DELETE ON "ticket_validations"
  FOR EACH ROW EXECUTE FUNCTION "forbid_mutation"();

CREATE TRIGGER "audit_logs_append_only"
  BEFORE UPDATE OR DELETE ON "audit_logs"
  FOR EACH ROW EXECUTE FUNCTION "forbid_mutation"();
