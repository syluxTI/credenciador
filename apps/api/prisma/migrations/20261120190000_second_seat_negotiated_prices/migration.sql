ALTER TABLE "products" ADD COLUMN "second_seat_enabled" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "orders" ADD COLUMN "includes_second_seat" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "orders" ADD COLUMN "second_seat_surcharge_cents" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "order_items" ADD COLUMN "negotiated" BOOLEAN NOT NULL DEFAULT false;
UPDATE "products" SET "second_seat_enabled" = true WHERE lower("name") LIKE '%academia%';
ALTER TABLE "orders" DROP CONSTRAINT "orders_amounts_chk";
ALTER TABLE "orders" ADD CONSTRAINT "orders_amounts_chk"
  CHECK (
    "subtotal_cents" > 0
    AND "partner_surcharge_cents" >= 0
    AND ("includes_partner" OR "partner_surcharge_cents" = 0)
    AND "second_seat_surcharge_cents" >= 0
    AND ("includes_second_seat" OR "second_seat_surcharge_cents" = 0)
    AND "total_cents" >= 0 AND "total_cents" <= "subtotal_cents" + "partner_surcharge_cents" + "second_seat_surcharge_cents"
    AND "refunded_cents" >= 0 AND "refunded_cents" <= "total_cents"
  );
