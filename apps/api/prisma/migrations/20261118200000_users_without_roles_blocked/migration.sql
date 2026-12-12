-- Prestadores cadastrados sem perfil (18/11/2026): o admin define o perfil e libera o acesso depois.
-- Conta sem perfil só pode existir BLOQUEADA ou DESATIVADA; ativa ou convidada continua exigindo ao menos um perfil
-- (assim o banco também barra "desbloquear" antes de o admin escolher o perfil).
ALTER TABLE "users" DROP CONSTRAINT "users_roles_not_empty_chk";
ALTER TABLE "users" ADD CONSTRAINT "users_roles_not_empty_chk"
  CHECK ("roles" IS NOT NULL AND (cardinality("roles") >= 1 OR "status" IN ('BLOCKED', 'DEACTIVATED')));
