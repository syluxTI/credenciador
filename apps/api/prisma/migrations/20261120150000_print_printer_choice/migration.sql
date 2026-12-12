ALTER TABLE "print_stations" ADD COLUMN "printers" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
ALTER TABLE "badge_label_print_jobs" ADD COLUMN "requested_printer" VARCHAR(60);
