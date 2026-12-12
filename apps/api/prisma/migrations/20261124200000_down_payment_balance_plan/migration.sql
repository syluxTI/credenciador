-- Venda com ENTRADA e saldo parcelado: plano do saldo no pedido (só colunas novas, nada existente muda).

-- AlterTable
ALTER TABLE "orders" ADD COLUMN     "balance_installments" INTEGER,
ADD COLUMN     "balance_note" VARCHAR(200),
ADD COLUMN     "balance_plan_confirmed_at" TIMESTAMPTZ(6),
ADD COLUMN     "down_payment_cents" INTEGER;


-- Plano completo ou nenhum.
ALTER TABLE "orders" ADD CONSTRAINT "orders_balance_plan_chk" CHECK (("balance_installments" IS NULL AND "down_payment_cents" IS NULL AND "balance_plan_confirmed_at" IS NULL) OR ("balance_installments" BETWEEN 1 AND 60 AND "down_payment_cents" > 0 AND "balance_plan_confirmed_at" IS NOT NULL));
