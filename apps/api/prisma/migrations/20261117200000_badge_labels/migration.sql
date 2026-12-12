-- Etiqueta do crachá (adição /sistemas/adicao): registro das impressões na Brother QL-800.
-- CreateEnum
CREATE TYPE "BadgeLabelPrintKind" AS ENUM ('CHECKIN', 'REPRINT', 'BATCH');

-- CreateTable
CREATE TABLE "badge_label_prints" (
    "id" UUID NOT NULL,
    "ticket_id" UUID NOT NULL,
    "event_id" UUID NOT NULL,
    "validation_id" UUID,
    "kind" "BadgeLabelPrintKind" NOT NULL,
    "printed_by_id" UUID NOT NULL,
    "client_request_id" UUID NOT NULL,
    "printed_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "badge_label_prints_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "badge_label_prints_ticket_id_printed_at_idx" ON "badge_label_prints"("ticket_id", "printed_at");

-- CreateIndex
CREATE INDEX "badge_label_prints_event_id_printed_at_idx" ON "badge_label_prints"("event_id", "printed_at");

-- CreateIndex
CREATE INDEX "badge_label_prints_printed_by_id_client_request_id_idx" ON "badge_label_prints"("printed_by_id", "client_request_id");

-- AddForeignKey
ALTER TABLE "badge_label_prints" ADD CONSTRAINT "badge_label_prints_ticket_id_fkey" FOREIGN KEY ("ticket_id") REFERENCES "tickets"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "badge_label_prints" ADD CONSTRAINT "badge_label_prints_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "events"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "badge_label_prints" ADD CONSTRAINT "badge_label_prints_validation_id_fkey" FOREIGN KEY ("validation_id") REFERENCES "ticket_validations"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "badge_label_prints" ADD CONSTRAINT "badge_label_prints_printed_by_id_fkey" FOREIGN KEY ("printed_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

