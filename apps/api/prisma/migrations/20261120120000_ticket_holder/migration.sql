ALTER TABLE "tickets" ADD COLUMN "holder_name" VARCHAR(200), ADD COLUMN "holder_name_search" VARCHAR(200), ADD COLUMN "holder_email" VARCHAR(254);
CREATE INDEX "tickets_holder_name_search_trgm_idx" ON "tickets" USING GIN ("holder_name_search" gin_trgm_ops);
