begin;

insert into payment_approvals (id, order_id, requested_by_id, amount_cents, status, decided_by_id, decided_at, decision_note, created_at)
select gen_random_uuid(), o.id, '01a1f0f1-462f-76f2-9e20-e5a5bd9ec37f', 200000, 'APPROVED', '01a1e5e9-168d-703d-a49d-032d3fe2ff06', now(),
  'Entrada de R$ 2.000 via PIX conferida; saldo negociado fora do sistema. Aprovado pelo admin em 21/11/2026 (ajuste manual).', now()
from orders o
where o.id = '01a1ff01-552d-75ad-9e2f-d7c65d4c421d' and o.status = 'CLOSED';

update orders
set status = 'PAID', paid_at = now(), updated_at = now()
where id = '01a1ff01-552d-75ad-9e2f-d7c65d4c421d' and status = 'CLOSED';

commit;
