-- Logo oficial do produto enviado por upload (somente ADMIN envia; leitura pública e imutável).
ALTER TYPE "FilePurpose" ADD VALUE 'PRODUCT_LOGO';

ALTER TABLE "products" ADD COLUMN "logo_file_id" UUID;

ALTER TABLE "products" ADD CONSTRAINT "products_logo_file_id_fkey"
  FOREIGN KEY ("logo_file_id") REFERENCES "stored_files"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE INDEX "products_logo_file_id_idx" ON "products"("logo_file_id");
