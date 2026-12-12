-- Remoção do uso de e-mail: primeiro acesso por "CPF/CNPJ + dado da compra" e recuperação de senha pelo administrador.

-- Fluxos antigos (código por e-mail) não têm mais significado: eram de curta duração.
DELETE FROM "first_access_flows";

ALTER TABLE "first_access_flows"
  DROP COLUMN "email",
  DROP COLUMN "code_hash",
  DROP COLUMN "code_expires_at",
  DROP COLUMN "attempts",
  DROP COLUMN "resend_count",
  DROP COLUMN "last_sent_at",
  DROP COLUMN "verified_at";

-- Recuperação por link de e-mail deixa de existir.
DROP TABLE "password_reset_tokens";

-- E-mail é apenas dado: o cliente pode não ter; a equipe sempre tem (login).
ALTER TABLE "users" DROP COLUMN "email_verified_at";
ALTER TABLE "users" ALTER COLUMN "email" DROP NOT NULL;
ALTER TABLE "users"
  ADD CONSTRAINT "users_staff_email_chk" CHECK ("role" = 'CUSTOMER' OR "email" IS NOT NULL);
