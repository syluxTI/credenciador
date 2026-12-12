-- Formulário de fechamento B2B (adição /sistemas/ajuste-from-mirante): sócio (+30%), endereço da empresa,
-- histórico de e-mail/WhatsApp e validade de 7 dias do link.

-- CreateEnum
CREATE TYPE "ContactField" AS ENUM ('EMAIL', 'PHONE');

-- CreateEnum
CREATE TYPE "ContactChangeSource" AS ENUM ('FORM', 'STAFF');

-- AlterTable
ALTER TABLE "customers" ADD COLUMN     "address" JSONB;

-- AlterTable
ALTER TABLE "orders" ADD COLUMN     "form_expires_at" TIMESTAMPTZ(6),
ADD COLUMN     "includes_partner" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "partner_surcharge_cents" INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "order_partners" (
    "order_id" UUID NOT NULL,
    "full_name" VARCHAR(160) NOT NULL,
    "document" VARCHAR(11) NOT NULL,
    "job_title" VARCHAR(120) NOT NULL,
    "email" CITEXT NOT NULL,
    "phone" VARCHAR(20) NOT NULL,
    "customer_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "order_partners_pkey" PRIMARY KEY ("order_id")
);

-- CreateTable
CREATE TABLE "customer_contact_changes" (
    "id" UUID NOT NULL,
    "customer_id" UUID NOT NULL,
    "field" "ContactField" NOT NULL,
    "previous_value" VARCHAR(320),
    "new_value" VARCHAR(320) NOT NULL,
    "source" "ContactChangeSource" NOT NULL,
    "order_id" UUID,
    "changed_by_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "customer_contact_changes_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "order_partners_customer_id_idx" ON "order_partners"("customer_id");

-- CreateIndex
CREATE INDEX "customer_contact_changes_customer_id_created_at_idx" ON "customer_contact_changes"("customer_id", "created_at");

-- AddForeignKey
ALTER TABLE "order_partners" ADD CONSTRAINT "order_partners_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_partners" ADD CONSTRAINT "order_partners_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_contact_changes" ADD CONSTRAINT "customer_contact_changes_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_contact_changes" ADD CONSTRAINT "customer_contact_changes_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_contact_changes" ADD CONSTRAINT "customer_contact_changes_changed_by_id_fkey" FOREIGN KEY ("changed_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Valores do pedido: o total pode passar do subtotal pelo acréscimo do sócio (e só com sócio).
ALTER TABLE "orders" DROP CONSTRAINT "orders_amounts_chk";
ALTER TABLE "orders" ADD CONSTRAINT "orders_amounts_chk"
  CHECK (
    "subtotal_cents" > 0
    AND "partner_surcharge_cents" >= 0
    AND ("includes_partner" OR "partner_surcharge_cents" = 0)
    AND "total_cents" >= 0 AND "total_cents" <= "subtotal_cents" + "partner_surcharge_cents"
    AND "refunded_cents" >= 0 AND "refunded_cents" <= "total_cents"
  );

-- Links já gerados: valem 7 dias a partir do fechamento.
UPDATE "orders" SET "form_expires_at" = "closed_at" + INTERVAL '7 days'
  WHERE "form_token_hash" IS NOT NULL AND "closed_at" IS NOT NULL AND "form_expires_at" IS NULL;
