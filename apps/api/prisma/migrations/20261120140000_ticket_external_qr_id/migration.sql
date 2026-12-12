ALTER TABLE "tickets" ADD COLUMN "external_qr_id" VARCHAR(64);
CREATE INDEX "tickets_event_id_external_qr_id_idx" ON "tickets" ("event_id", "external_qr_id");
