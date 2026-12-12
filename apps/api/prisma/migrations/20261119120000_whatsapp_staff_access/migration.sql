-- Acesso da equipe pelo WhatsApp (uazapi): conexão (singleton) e fila de envios de convite.
CREATE TYPE "AccessMessageStatus" AS ENUM ('QUEUED', 'SENDING', 'SENT', 'FAILED', 'CANCELED');

CREATE TABLE "whatsapp_connections" (
    "id" TEXT NOT NULL DEFAULT 'default',
    "base_url" TEXT NOT NULL,
    "token_ciphertext" TEXT NOT NULL,
    "token_hint" VARCHAR(8) NOT NULL,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by_id" UUID,

    CONSTRAINT "whatsapp_connections_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "whatsapp_connections_singleton_chk" CHECK ("id" = 'default')
);

CREATE TABLE "staff_access_messages" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "requested_by_id" UUID,
    "invite_id" UUID,
    "status" "AccessMessageStatus" NOT NULL DEFAULT 'QUEUED',
    "error" VARCHAR(300),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "started_at" TIMESTAMPTZ(6),
    "finished_at" TIMESTAMPTZ(6),

    CONSTRAINT "staff_access_messages_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "staff_access_messages_status_created_at_idx" ON "staff_access_messages"("status", "created_at");
CREATE INDEX "staff_access_messages_user_id_created_at_idx" ON "staff_access_messages"("user_id", "created_at" DESC);

ALTER TABLE "whatsapp_connections" ADD CONSTRAINT "whatsapp_connections_updated_by_id_fkey" FOREIGN KEY ("updated_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "staff_access_messages" ADD CONSTRAINT "staff_access_messages_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "staff_access_messages" ADD CONSTRAINT "staff_access_messages_requested_by_id_fkey" FOREIGN KEY ("requested_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "staff_access_messages" ADD CONSTRAINT "staff_access_messages_invite_id_fkey" FOREIGN KEY ("invite_id") REFERENCES "staff_invites"("id") ON DELETE SET NULL ON UPDATE CASCADE;
