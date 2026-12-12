begin;

insert into ticket_categories (id, event_id, name, name_key, created_at)
values (gen_random_uuid(), '01a1e5e9-166b-75e8-9d6c-20dae9849cbe', 'Gold', 'gold', now())
on conflict (event_id, name_key) do nothing;

insert into customers (id, document, document_type, name, name_search, email, phone, company, company_search, job_title, created_at, updated_at)
values
  ('d817d2df-ea52-4594-8cbe-cab3b0842548', '60618387439', 'CPF', 'Luiz Fernando', 'luiz fernando', 'luiz.fernando.7421@exemplo.com.br', '31984467210', 'Horizonte Logística Ltda', 'horizonte logistica ltda', 'Diretor de Operações', now(), now()),
  ('646d36f0-34a2-4f43-8133-a703381af7d0', '32905973269', 'CPF', 'Helena Marques Vilar', 'helena marques vilar', 'helena.vilar.3185@exemplo.com.br', '41996318274', 'Vilar & Prado Arquitetura', 'vilar & prado arquitetura', 'Sócia-diretora', now(), now());

insert into tickets (id, event_id, customer_id, category_id, status, source, origin, validated_at, created_at, updated_at)
values
  ('c0801186-cd18-472f-b549-91704b89232e', '01a1e5e9-166b-75e8-9d6c-20dae9849cbe', 'd817d2df-ea52-4594-8cbe-cab3b0842548', null, 'VALIDATED', 'MANUAL', 'SALE', now(), now(), now()),
  ('9e15d11f-3a8e-48c5-948c-97f2d8ae8592', '01a1e5e9-166b-75e8-9d6c-20dae9849cbe', '646d36f0-34a2-4f43-8133-a703381af7d0',
    (select id from ticket_categories where event_id = '01a1e5e9-166b-75e8-9d6c-20dae9849cbe' and name_key = 'gold'),
    'VALIDATED', 'MANUAL', 'SALE', now(), now(), now());

insert into ticket_validations (id, ticket_id, event_id, event_day, validated_by_id, outcome, method, created_at)
values
  (gen_random_uuid(), 'c0801186-cd18-472f-b549-91704b89232e', '01a1e5e9-166b-75e8-9d6c-20dae9849cbe', '2026-11-21', '01a1e5e9-168d-703d-a49d-032d3fe2ff06', 'APPROVED', 'MANUAL_SEARCH', now()),
  (gen_random_uuid(), '9e15d11f-3a8e-48c5-948c-97f2d8ae8592', '01a1e5e9-166b-75e8-9d6c-20dae9849cbe', '2026-11-21', '01a1e5e9-168d-703d-a49d-032d3fe2ff06', 'APPROVED', 'MANUAL_SEARCH', now());

insert into orders (id, event_id, customer_id, ticket_id, channel, status, seller_id, created_by_id, subtotal_cents, total_cents, created_at, closed_at, paid_at, updated_at)
values
  ('e20a7810-6309-4c9b-a6bb-11c46e8deec5', '01a1e5e9-166b-75e8-9d6c-20dae9849cbe', 'd817d2df-ea52-4594-8cbe-cab3b0842548', 'c0801186-cd18-472f-b549-91704b89232e', 'SELLER', 'PAID', '01a1f0f1-4629-76e9-978a-bede090592e5', '01a1e5e9-168d-703d-a49d-032d3fe2ff06', 2200000, 2200000, now(), now(), now(), now()),
  ('e59bbe34-ff1d-4285-ae8f-418b862b7d9e', '01a1e5e9-166b-75e8-9d6c-20dae9849cbe', '646d36f0-34a2-4f43-8133-a703381af7d0', '9e15d11f-3a8e-48c5-948c-97f2d8ae8592', 'SELLER', 'PAID', '01a1f0f1-4629-76e9-978a-bede090592e5', '01a1e5e9-168d-703d-a49d-032d3fe2ff06', 100000, 100000, now(), now(), now(), now());

insert into order_items (id, order_id, product_id, condition, unit_price_cents, negotiated, created_at)
values
  (gen_random_uuid(), 'e20a7810-6309-4c9b-a6bb-11c46e8deec5', '01a1f400-212c-73af-bd46-cd526e4d412a', 'INSTALLMENTS', 2200000, false, now()),
  (gen_random_uuid(), 'e59bbe34-ff1d-4285-ae8f-418b862b7d9e', '01a1f416-7486-721e-8007-2b3dc0b10810', 'CASH', 100000, true, now());

insert into payment_approvals (id, order_id, requested_by_id, amount_cents, status, decided_by_id, decided_at, decision_note, created_at)
values
  (gen_random_uuid(), 'e20a7810-6309-4c9b-a6bb-11c46e8deec5', '01a1f0f1-4629-76e9-978a-bede090592e5', 2200000, 'APPROVED', '01a1e5e9-168d-703d-a49d-032d3fe2ff06', now(), 'Venda confirmada pelo superior; comprovante pendente. Lançamento manual autorizado pelo admin em 21/11/2026.', now()),
  (gen_random_uuid(), 'e59bbe34-ff1d-4285-ae8f-418b862b7d9e', '01a1f0f1-4629-76e9-978a-bede090592e5', 100000, 'APPROVED', '01a1e5e9-168d-703d-a49d-032d3fe2ff06', now(), 'Venda confirmada pelo superior; comprovante pendente. Lançamento manual autorizado pelo admin em 21/11/2026.', now());

commit;
