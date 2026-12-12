-- Aprovação do pagamento: o pedido quitado fica PAYMENT_REVIEW até o líder do vendedor ou um ADMIN aprovar;
-- só então vira PAID e entra na meta, no ranking e no vendido individual. Recusa marca os pagamentos (rejected_at).

-- AlterEnum
ALTER TYPE "OrderStatus" ADD VALUE 'PAYMENT_REVIEW' BEFORE 'PAID';

-- AlterTable
ALTER TABLE "payments" ADD COLUMN     "rejected_at" TIMESTAMPTZ(6),
ADD COLUMN     "rejected_in_approval_id" UUID;

-- CreateTable
CREATE TABLE "payment_approvals" (
    "id" UUID NOT NULL,
    "order_id" UUID NOT NULL,
    "requested_by_id" UUID NOT NULL,
    "amount_cents" INTEGER NOT NULL,
    "status" "ApprovalStatus" NOT NULL DEFAULT 'PENDING',
    "decided_by_id" UUID,
    "decided_at" TIMESTAMPTZ(6),
    "decision_note" VARCHAR(300),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "payment_approvals_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "payment_approvals_status_created_at_idx" ON "payment_approvals"("status", "created_at");

-- CreateIndex
CREATE INDEX "payment_approvals_order_id_idx" ON "payment_approvals"("order_id");

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_rejected_in_approval_id_fkey" FOREIGN KEY ("rejected_in_approval_id") REFERENCES "payment_approvals"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_approvals" ADD CONSTRAINT "payment_approvals_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_approvals" ADD CONSTRAINT "payment_approvals_requested_by_id_fkey" FOREIGN KEY ("requested_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_approvals" ADD CONSTRAINT "payment_approvals_decided_by_id_fkey" FOREIGN KEY ("decided_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Uma aprovação de pagamento PENDENTE por pedido.
CREATE UNIQUE INDEX "payment_approvals_one_pending_per_order" ON "payment_approvals"("order_id") WHERE "status" = 'PENDING';
