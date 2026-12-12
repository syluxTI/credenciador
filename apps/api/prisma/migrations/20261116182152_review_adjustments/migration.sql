-- Ajustes da revisão do desenho (docs/04 §8). Parte gerada pelo Prisma + objetos só-SQL ao final.

-- ── ticket_validations.event_id (§8.4) ─────────────────────────────────────
-- Coluna nasce nula, é preenchida a partir do ingresso e só então vira NOT NULL.
-- A tabela é append-only: o trigger é suspenso apenas dentro desta migration para o preenchimento.
ALTER TABLE "ticket_validations" ADD COLUMN "event_id" UUID;
ALTER TABLE "ticket_validations" DISABLE TRIGGER "ticket_validations_append_only";
UPDATE "ticket_validations" tv SET "event_id" = t."event_id" FROM "tickets" t WHERE t."id" = tv."ticket_id";
ALTER TABLE "ticket_validations" ENABLE TRIGGER "ticket_validations_append_only";
ALTER TABLE "ticket_validations" ALTER COLUMN "event_id" SET NOT NULL;

-- ── tickets: origem da revogação (§8.3) ────────────────────────────────────
ALTER TABLE "tickets" ADD COLUMN "revoked_by_id" UUID,
ADD COLUMN "revoked_import_id" UUID;

-- CreateIndex
CREATE INDEX "ticket_validations_event_id_created_at_idx" ON "ticket_validations"("event_id", "created_at");

-- CreateIndex
CREATE INDEX "tickets_event_id_external_order_id_idx" ON "tickets"("event_id", "external_order_id");

-- AddForeignKey
ALTER TABLE "tickets" ADD CONSTRAINT "tickets_revoked_by_id_fkey" FOREIGN KEY ("revoked_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tickets" ADD CONSTRAINT "tickets_revoked_import_id_fkey" FOREIGN KEY ("revoked_import_id") REFERENCES "imports"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ticket_validations" ADD CONSTRAINT "ticket_validations_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "events"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ═══ Objetos só-SQL (o Prisma não os modela; NÃO remover) ═══════════════════

-- §8.2 Chave de reconciliação: o código externo identifica o ingresso no evento, qualquer que seja a origem.
DROP INDEX "tickets_external_ticket_key";
CREATE UNIQUE INDEX "tickets_external_ticket_key"
  ON "tickets" ("event_id", "external_ticket_id")
  WHERE "external_ticket_id" IS NOT NULL;

-- §8.4 Situação REVOKED se e somente se houver data de revogação.
UPDATE "tickets" SET "revoked_at" = now() WHERE "status" = 'REVOKED' AND "revoked_at" IS NULL;
UPDATE "tickets" SET "revoked_at" = NULL, "revoked_reason" = NULL WHERE "status" <> 'REVOKED' AND "revoked_at" IS NOT NULL;
ALTER TABLE "tickets" ADD CONSTRAINT "tickets_revoked_consistency_chk"
  CHECK (("status" = 'REVOKED') = ("revoked_at" IS NOT NULL));

-- §8.4 VALIDATED é terminal: não volta a outra situação nem muda de titular, evento ou horário de validação.
CREATE FUNCTION "tickets_guard_validated"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD."status" = 'VALIDATED' AND (
       NEW."status" <> 'VALIDATED'
    OR NEW."validated_at" IS DISTINCT FROM OLD."validated_at"
    OR NEW."customer_id" <> OLD."customer_id"
    OR NEW."event_id" <> OLD."event_id"
  ) THEN
    RAISE EXCEPTION 'Ingresso já validado não pode mudar de situação, titular, evento ou horário de validação'
      USING ERRCODE = 'CRD02';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER "tickets_validated_terminal"
  BEFORE UPDATE ON "tickets"
  FOR EACH ROW EXECUTE FUNCTION "tickets_guard_validated"();

-- §8.2 Uma importação em processamento por evento.
CREATE UNIQUE INDEX "imports_one_processing_per_event"
  ON "imports" ("event_id")
  WHERE "status" = 'PROCESSING';
