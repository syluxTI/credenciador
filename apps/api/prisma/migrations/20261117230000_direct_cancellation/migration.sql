-- Cancelamento direto (ADMIN; LEADER nos pedidos que gere): o pedido de cancelamento nasce aprovado por quem pediu.
-- AlterTable
ALTER TABLE "cancellation_requests" ADD COLUMN     "direct" BOOLEAN NOT NULL DEFAULT false;


-- Ninguém decide o próprio pedido, EXCETO no cancelamento direto (marcado pela API só para quem pode cancelar sem aprovação).
ALTER TABLE "cancellation_requests" DROP CONSTRAINT "cancellation_requests_not_self_chk";
ALTER TABLE "cancellation_requests" ADD CONSTRAINT "cancellation_requests_not_self_chk"
  CHECK ("status" NOT IN ('APPROVED', 'REJECTED') OR "decided_by_id" IS DISTINCT FROM "requested_by_id" OR ("direct" AND "status" = 'APPROVED'));
