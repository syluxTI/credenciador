-- Impressão remota da etiqueta (ajuste do teste com o PO, 18/11): computadores de impressão e fila de trabalhos.
-- CreateEnum
CREATE TYPE "PrintJobStatus" AS ENUM ('PENDING', 'PRINTING', 'PRINTED', 'FAILED', 'EXPIRED');

-- CreateTable
CREATE TABLE "print_stations" (
    "id" UUID NOT NULL,
    "name" VARCHAR(60) NOT NULL,
    "user_id" UUID NOT NULL,
    "last_seen_at" TIMESTAMPTZ(6) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "print_stations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "badge_label_print_jobs" (
    "id" UUID NOT NULL,
    "event_id" UUID NOT NULL,
    "ticket_id" UUID NOT NULL,
    "kind" "BadgeLabelPrintKind" NOT NULL,
    "status" "PrintJobStatus" NOT NULL DEFAULT 'PENDING',
    "station_id" UUID,
    "claimed_station_id" UUID,
    "validation_id" UUID,
    "requested_by_id" UUID NOT NULL,
    "client_request_id" UUID NOT NULL,
    "error" VARCHAR(200),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "claimed_at" TIMESTAMPTZ(6),
    "finished_at" TIMESTAMPTZ(6),

    CONSTRAINT "badge_label_print_jobs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "print_stations_last_seen_at_idx" ON "print_stations"("last_seen_at");

-- CreateIndex
CREATE INDEX "badge_label_print_jobs_status_created_at_idx" ON "badge_label_print_jobs"("status", "created_at");

-- CreateIndex
CREATE INDEX "badge_label_print_jobs_ticket_id_created_at_idx" ON "badge_label_print_jobs"("ticket_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "badge_label_print_jobs_requested_by_id_client_request_id_key" ON "badge_label_print_jobs"("requested_by_id", "client_request_id");

-- AddForeignKey
ALTER TABLE "print_stations" ADD CONSTRAINT "print_stations_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "badge_label_print_jobs" ADD CONSTRAINT "badge_label_print_jobs_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "events"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "badge_label_print_jobs" ADD CONSTRAINT "badge_label_print_jobs_ticket_id_fkey" FOREIGN KEY ("ticket_id") REFERENCES "tickets"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "badge_label_print_jobs" ADD CONSTRAINT "badge_label_print_jobs_station_id_fkey" FOREIGN KEY ("station_id") REFERENCES "print_stations"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "badge_label_print_jobs" ADD CONSTRAINT "badge_label_print_jobs_claimed_station_id_fkey" FOREIGN KEY ("claimed_station_id") REFERENCES "print_stations"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "badge_label_print_jobs" ADD CONSTRAINT "badge_label_print_jobs_validation_id_fkey" FOREIGN KEY ("validation_id") REFERENCES "ticket_validations"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "badge_label_print_jobs" ADD CONSTRAINT "badge_label_print_jobs_requested_by_id_fkey" FOREIGN KEY ("requested_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Trabalho remoto é de check-in ou reimpressão (lote é só no computador do admin).
ALTER TABLE "badge_label_print_jobs" ADD CONSTRAINT "badge_label_print_jobs_kind_chk" CHECK ("kind" IN ('CHECKIN', 'REPRINT'));
