-- Ponto de partida do reset para o evento real (18/11/2026 23:17:52 UTC: produção limpa e equipe cadastrada).
ALTER TABLE "events" ADD COLUMN "reset_baseline_at" TIMESTAMPTZ(6);
UPDATE "events" SET "reset_baseline_at" = '2026-11-18T23:17:52Z' WHERE "is_default" = true;

-- O reset para o evento real precisa devolver ingressos antigos ao estado anterior aos check-ins apagados.
-- Mesmo mecanismo da retenção: a exceção vale só dentro da transação que faz set_config('app.event_reset', 'on', true).
CREATE OR REPLACE FUNCTION "tickets_guard_validated"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF current_setting('app.event_reset', true) = 'on' THEN
    RETURN NEW;
  END IF;
  IF OLD."status" = 'VALIDATED' AND (
       NEW."status" <> 'VALIDATED'
    OR NEW."validated_at" IS DISTINCT FROM OLD."validated_at"
    OR NEW."customer_id" <> OLD."customer_id"
    OR NEW."event_id" <> OLD."event_id"
  ) THEN
    RAISE EXCEPTION 'Ingresso já validado não pode mudar de situação, titular, evento ou horário de validação'
      USING ERRCODE = 'CRD02';
  END IF;
  RETURN NEW;
END;
$$;
