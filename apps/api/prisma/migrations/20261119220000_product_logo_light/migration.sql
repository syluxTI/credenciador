-- Logo do produto para o TEMA CLARO (opcional). Sem ele, a PWA gera a versão clara a partir do logo escuro.

-- AlterTable
ALTER TABLE "products" ADD COLUMN     "logo_light_file_id" UUID;

-- CreateIndex
CREATE INDEX "products_logo_light_file_id_idx" ON "products"("logo_light_file_id");

-- AddForeignKey
ALTER TABLE "products" ADD CONSTRAINT "products_logo_light_file_id_fkey" FOREIGN KEY ("logo_light_file_id") REFERENCES "stored_files"("id") ON DELETE SET NULL ON UPDATE CASCADE;

