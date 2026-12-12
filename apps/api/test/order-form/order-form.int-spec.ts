/* eslint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-argument -- o corpo das respostas do supertest é `any`; os testes o inspecionam livremente */
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { RateLimitService } from '../../src/infra/rate-limit/rate-limit.service.js';
import { generateCnpj, generateCpf } from '../../src/cli/document-generator.js';
import { anonymous } from '../helpers/index.js';
import { closedOrder, createSalesWorld, newCustomer, openOrder, paidOrder, pay, type SalesWorld } from '../orders/sales-fixtures.js';

const tokenOf = (formUrl: string): string => formUrl.split('#')[1] as string;
const post = (w: SalesWorld, path: string, body: unknown) => anonymous(w.ctx).post(`/public/order-form/${path}`).send(body as object);

const ADDRESS = { zipCode: '01310-100', street: 'Rua de Teste', number: '100', district: 'Centro', city: 'São Paulo', state: 'SP' };
const person = (overrides: Record<string, unknown> = {}) => ({
  fullName: 'Pessoa Contrato Teste',
  document: generateCpf(),
  jobTitle: 'Diretor',
  email: 'contrato@exemplo.test',
  phone: '(11) 98765-4321',
  ...overrides,
});

function answers(overrides: Record<string, unknown> = {}, rep: Record<string, unknown> = {}) {
  return {
    company: { document: generateCnpj(), legalName: 'Empresa Teste Ltda', address: ADDRESS },
    representative: person(rep),
    includesPartner: false,
    acceptsTerms: true,
    ...overrides,
  };
}

describe('formulário público de fechamento', () => {
  let w: SalesWorld;
  beforeAll(async () => {
    w = await createSalesWorld();
  });
  afterAll(async () => {
    await w.ctx.close();
  });

  const PARTNER_CASH = 65_000; // 50.000 + 30%

  it('inspect pré-preenche com a base: CPF mascarado, hasDocumentOnFile só com CPF, totais com e sem sócio', async () => {
    const customer = await newCustomer(w, {
      name: 'Maria da Base',
      company: 'Empresa Base Ltda',
      companyDocument: generateCnpj(),
      jobTitle: 'CEO',
      phone: '11987654321',
      address: { zipCode: '01310100', street: 'Av Base', number: '10', complement: null, district: 'Centro', city: 'São Paulo', state: 'SP' },
    });
    const order = await closedOrder(w.anna, customer.id, w.second.id);
    expect(order.formExpiresAt).not.toBeNull();
    const days = (new Date(order.formExpiresAt).getTime() - new Date(order.closedAt).getTime()) / 86_400_000;
    expect(days).toBeCloseTo(7, 3);
    const res = await post(w, 'inspect', { token: tokenOf(order.formUrl) }).expect(200);
    expect(res.body).toMatchObject({
      orderNumber: order.number,
      status: 'CLOSED',
      sellerDisplayName: 'Anna V.',
      subtotalCents: 50_000,
      totalCents: 50_000,
      totalWithoutPartnerCents: 50_000,
      totalWithPartnerCents: PARTNER_CASH,
      includesPartner: false,
      partnerLocked: false,
      editable: true,
      submittedAt: null,
      expiresAt: order.formExpiresAt,
      items: [{ productName: 'Produto Beta', condition: 'CASH', unitPriceCents: 50_000 }],
      prefill: {
        company: { legalName: 'Empresa Base Ltda', address: { street: 'Av Base', complement: null } },
        representative: { fullName: 'Maria da Base', hasDocumentOnFile: true, jobTitle: 'CEO', phone: '11987654321' },
        partner: null,
      },
    });
    expect(res.body.prefill.representative.documentMasked).toMatch(/^\*\*\*\./);
    expect(JSON.stringify(res.body)).not.toContain(customer.document);
    // participante com CNPJ como documento: não há CPF na base
    const cnpjCustomer = await newCustomer(w, { document: generateCnpj(), documentType: 'CNPJ' });
    const second = await closedOrder(w.bruno, cnpjCustomer.id, w.second.id);
    const other = await post(w, 'inspect', { token: tokenOf(second.formUrl) }).expect(200);
    expect(other.body.prefill.representative).toMatchObject({ hasDocumentOnFile: false, documentMasked: null });
  });

  it('link inválido, pedido aberto ou token de outro pedido: 410 com mensagem uniforme', async () => {
    const open = await openOrder(w.anna, (await newCustomer(w)).id, [{ productId: w.second.id, condition: 'CASH' }]);
    expect(open.formUrl).toBeNull();
    expect(open.formExpiresAt).toBeNull();
    const fake = await post(w, 'inspect', { token: 'x'.repeat(27) }).expect(410);
    expect(fake.body.code).toBe('ORDER_FORM_INVALID');
    const noBody = await post(w, 'inspect', { token: 'curto' }).expect(422);
    expect(noBody.body.code).toBe('VALIDATION_ERROR');
  });

  it('enviar grava tudo, muda CLOSED para FORM_FILLED, avisa o vendedor (com push) e permite reenviar', async () => {
    const order = await closedOrder(w.anna, (await newCustomer(w)).id, w.second.id);
    const token = tokenOf(order.formUrl);
    const sent = await post(w, 'submit', { token, answers: answers() }).expect(200);
    expect(sent.body).toMatchObject({ orderNumber: order.number, totalCents: 50_000, includesPartner: false, paid: false, paymentOptions: ['CASHIER'] });
    const detail = (await w.anna.client.get(`/orders/${order.id}`).expect(200)).body;
    expect(detail.status).toBe('FORM_FILLED');
    expect(detail.formFilledAt).not.toBeNull();
    const notices = await w.ctx.prisma.notice.findMany({ where: { kind: 'FORM_FILLED', targetUserIds: { has: w.anna.user.id } } });
    expect(notices.some((n) => n.body.includes(`pedido ${order.number}`))).toBe(true);
    const before = notices.length;
    await post(w, 'submit', { token, answers: answers({}, { fullName: 'Nome Corrigido Teste' }) }).expect(200);
    const stored = await w.ctx.prisma.orderContractForm.findUniqueOrThrow({ where: { orderId: order.id } });
    expect((stored.answers as { representative: { fullName: string } }).representative.fullName).toBe('Nome Corrigido Teste');
    expect(await w.ctx.prisma.notice.count({ where: { kind: 'FORM_FILLED', targetUserIds: { has: w.anna.user.id } } })).toBe(before);
    const again = await post(w, 'inspect', { token }).expect(200);
    expect(again.body.submittedAt).not.toBeNull();
    expect(again.body.prefill.representative.fullName).toBe('Nome Corrigido Teste');
    const audit = await w.ctx.prisma.auditLog.findFirstOrThrow({ where: { action: 'order.form_submitted', entityId: order.id } });
    expect(JSON.stringify(audit.metadata)).not.toContain('Corrigido');
  });

  it('validação B2B: CNPJ, CPF, aceite, UF e CEP inválidos voltam 422 por campo; pedido segue CLOSED', async () => {
    const order = await closedOrder(w.bruno, (await newCustomer(w)).id, w.second.id);
    const token = tokenOf(order.formUrl);
    const bad = answers({ acceptsTerms: false, company: { document: '11.111.111/0001-11', legalName: 'X', address: { ...ADDRESS, zipCode: '123', state: 'ZZ' } } }, { document: '111.111.111-11' });
    const res = await post(w, 'submit', { token, answers: bad }).expect(422);
    expect(res.body.code).toBe('VALIDATION_ERROR');
    const paths = (res.body.details as Array<{ path: string }>).map((d) => d.path).join('|');
    expect(paths).toContain('company.document');
    expect(paths).toContain('representative.document');
    expect(paths).toContain('acceptsTerms');
    expect((await w.bruno.client.get(`/orders/${order.id}`)).body.status).toBe('CLOSED');
  });

  it('CPF vazio usa o da base; sem CPF na base, 422 no campo; CPF do sócio igual ao de quem assina, 422', async () => {
    const customer = await newCustomer(w);
    const order = await closedOrder(w.anna, customer.id, w.second.id);
    const token = tokenOf(order.formUrl);
    await post(w, 'submit', { token, answers: answers({}, { document: '' }) }).expect(200);
    const stored = await w.ctx.prisma.orderContractForm.findUniqueOrThrow({ where: { orderId: order.id } });
    expect((stored.answers as { representative: { document: string } }).representative.document).toBe(customer.document);

    const cnpjCustomer = await newCustomer(w, { document: generateCnpj(), documentType: 'CNPJ' });
    const second = await closedOrder(w.bruno, cnpjCustomer.id, w.second.id);
    const noCpf = await post(w, 'submit', { token: tokenOf(second.formUrl), answers: answers({}, { document: '' }) }).expect(422);
    expect(noCpf.body.code).toBe('VALIDATION_ERROR');
    expect(noCpf.body.details[0].path).toContain('representative.document');

    // sócio com o mesmo CPF da base (deixado em branco) = mesmo CPF de quem assina
    const same = await post(w, 'submit', {
      token,
      answers: answers({ includesPartner: true, partner: person({ document: customer.document }) }, { document: '' }),
    }).expect(422);
    expect(same.body.details[0].path).toContain('partner.document');
    const dup = generateCpf();
    await post(w, 'submit', {
      token,
      answers: answers({ includesPartner: true, partner: person({ document: dup }) }, { document: dup }),
    }).expect(422);
  });

  it('sócio no formulário: +30%, grava OrderPartner ligado ao participante com o mesmo CPF, avisa o vendedor; desmarcar apaga', async () => {
    const partnerCustomer = await newCustomer(w);
    const order = await closedOrder(w.anna, (await newCustomer(w)).id, w.second.id);
    const token = tokenOf(order.formUrl);
    const partner = person({ fullName: 'Socio Teste', document: partnerCustomer.document, email: 'socio@exemplo.test', jobTitle: 'Sócio' });
    const sent = await post(w, 'submit', { token, answers: answers({ includesPartner: true, partner }) }).expect(200);
    expect(sent.body).toMatchObject({ totalCents: PARTNER_CASH, includesPartner: true });
    const detail = (await w.anna.client.get(`/orders/${order.id}`).expect(200)).body;
    expect(detail).toMatchObject({ subtotalCents: 50_000, partnerSurchargeCents: 15_000, totalCents: PARTNER_CASH, includesPartner: true });
    expect(detail.partner).toMatchObject({ fullName: 'Socio Teste', customerId: partnerCustomer.id });
    expect(detail.partner.documentMasked).toMatch(/^\*\*\*\./);
    expect(JSON.stringify(detail)).not.toContain(partnerCustomer.document);
    const inspected = await post(w, 'inspect', { token }).expect(200);
    expect(inspected.body).toMatchObject({ includesPartner: true, totalCents: PARTNER_CASH });
    expect(inspected.body.prefill.partner).toMatchObject({ fullName: 'Socio Teste', hasDocumentOnFile: true });
    expect(JSON.stringify(inspected.body)).not.toContain(partnerCustomer.document);
    // reenvio com CPF do sócio em branco mantém o gravado
    await post(w, 'submit', { token, answers: answers({ includesPartner: true, partner: person({ document: '', fullName: 'Socio Renomeado' }) }) }).expect(200);
    const row = await w.ctx.prisma.orderPartner.findUniqueOrThrow({ where: { orderId: order.id } });
    expect(row).toMatchObject({ fullName: 'Socio Renomeado', document: partnerCustomer.document });
    // aviso ao vendedor e auditoria sem CPF
    const notices = await w.ctx.prisma.notice.findMany({ where: { kind: 'FORM_FILLED', targetUserIds: { has: w.anna.user.id } } });
    expect(notices.some((n) => n.body.includes(`pedido ${order.number}`))).toBe(true);
    const audits = await w.ctx.prisma.auditLog.findMany({ where: { entityId: order.id, action: 'order.partner_changed' } });
    expect(audits).toHaveLength(1);
    expect(JSON.stringify(audits[0]?.metadata)).not.toContain(partnerCustomer.document);
    // desmarcar
    const off = await post(w, 'submit', { token, answers: answers({ includesPartner: false, partner: person() }) }).expect(200);
    expect(off.body).toMatchObject({ totalCents: 50_000, includesPartner: false });
    expect(await w.ctx.prisma.orderPartner.count({ where: { orderId: order.id } })).toBe(0);
    expect((await w.anna.client.get(`/orders/${order.id}`)).body).toMatchObject({ totalCents: 50_000, partnerSurchargeCents: 0, partner: null });
  });

  it('sócio com desconto: o desconto vale sobre o contrato inteiro (subtotal + acréscimo)', async () => {
    const order = await openOrder(w.anna, (await newCustomer(w)).id, [{ productId: w.second.id, condition: 'CASH' }]);
    const req = await w.anna.client.post(`/orders/${order.id}/discount-requests`).send({ percentBps: 1000, reason: 'Negociação' }).expect(201);
    await w.leader.client.post(`/approvals/discounts/${req.body.id}/decision`).send({ approve: true }).expect(200);
    const closed = (await w.anna.client.post(`/orders/${order.id}/close`).expect(200)).body;
    expect(closed.totalCents).toBe(45_000);
    const sent = await post(w, 'submit', { token: tokenOf(closed.formUrl), answers: answers({ includesPartner: true, partner: person() }) }).expect(200);
    expect(sent.body.totalCents).toBe(58_500); // (50.000 + 15.000) − 10%
    const inspected = await post(w, 'inspect', { token: tokenOf(closed.formUrl) }).expect(200);
    expect(inspected.body).toMatchObject({ discountBps: 1000, totalWithoutPartnerCents: 45_000, totalWithPartnerCents: 58_500 });
  });

  it('histórico de contato só quando quem assina é o participante (mesmo CPF)', async () => {
    const customer = await newCustomer(w, { email: 'antigo@exemplo.test', phone: '11911112222' });
    const order = await closedOrder(w.anna, customer.id, w.second.id);
    const token = tokenOf(order.formUrl);
    // outra pessoa assina: empresa atualiza, contato do participante não
    await post(w, 'submit', { token, answers: answers({}, { document: generateCpf(), email: 'outra@exemplo.test', phone: '11955556666', jobTitle: 'Gerente' }) }).expect(200);
    let fresh = await w.ctx.prisma.customer.findUniqueOrThrow({ where: { id: customer.id } });
    expect(fresh).toMatchObject({ email: 'antigo@exemplo.test', phone: '11911112222', company: 'Empresa Teste Ltda' });
    expect(fresh.companyDocument).toHaveLength(14);
    expect(fresh.address).toMatchObject({ zipCode: '01310100', state: 'SP' });
    expect(await w.ctx.prisma.customerContactChange.count({ where: { customerId: customer.id } })).toBe(0);
    // o próprio participante assina (mesmo CPF da base)
    await post(w, 'submit', { token, answers: answers({}, { document: customer.document, email: 'novo@exemplo.test', phone: '11999990000', jobTitle: 'Diretor' }) }).expect(200);
    fresh = await w.ctx.prisma.customer.findUniqueOrThrow({ where: { id: customer.id } });
    expect(fresh).toMatchObject({ email: 'novo@exemplo.test', phone: '11999990000', jobTitle: 'Diretor' });
    const changes = await w.ctx.prisma.customerContactChange.findMany({ where: { customerId: customer.id }, orderBy: { field: 'asc' } });
    expect(changes.map((c) => [c.field, c.previousValue, c.newValue, c.source, c.orderId])).toEqual([
      ['EMAIL', 'antigo@exemplo.test', 'novo@exemplo.test', 'FORM', order.id],
      ['PHONE', '11911112222', '11999990000', 'FORM', order.id],
    ]);
    // reenviar igual não repete o histórico (o mesmo número com DDI 55 e máscara também é igual)
    await post(w, 'submit', { token, answers: answers({}, { document: customer.document, email: 'novo@exemplo.test', phone: '+55 (11) 99999-0000' }) }).expect(200);
    expect(await w.ctx.prisma.customerContactChange.count({ where: { customerId: customer.id } })).toBe(2);
    fresh = await w.ctx.prisma.customer.findUniqueOrThrow({ where: { id: customer.id } });
    expect(fresh.phone).toBe('11999990000');
    const saved = await w.ctx.prisma.orderContractForm.findUniqueOrThrow({ where: { orderId: order.id } });
    expect(saved.answers).toMatchObject({ representative: { phone: '11999990000' } });
    expect(await w.ctx.prisma.auditLog.count({ where: { action: 'customer.updated_from_form', entityId: customer.id } })).toBe(3);
  });

  it('pago antes do formulário: aceita o envio, sócio travado; depois de enviado o link expira (410)', async () => {
    const order = await paidOrder(w, w.anna, (await newCustomer(w)).id, w.second.id);
    const token = tokenOf((await w.anna.client.get(`/orders/${order.id}`)).body.formUrl);
    const view = await post(w, 'inspect', { token }).expect(200);
    expect(view.body).toMatchObject({ status: 'PAID', partnerLocked: true, editable: true });
    const locked = await post(w, 'submit', { token, answers: answers({ includesPartner: true, partner: person() }) }).expect(409);
    expect(locked.body.code).toBe('ORDER_INVALID_STATE');
    const sent = await post(w, 'submit', { token, answers: answers() }).expect(200);
    expect(sent.body).toMatchObject({ paid: true, totalCents: 50_000, includesPartner: false });
    const detail = (await w.anna.client.get(`/orders/${order.id}`).expect(200)).body;
    expect(detail.status).toBe('PAID');
    expect(detail.formFilledAt).not.toBeNull();
    await post(w, 'inspect', { token }).expect(410);
    await post(w, 'submit', { token, answers: answers() }).expect(410);
  });

  it('formulário completo: sócio marcado depois do envio reabre o link (pendingPartnerData); pago com sócio pendente aceita envio', async () => {
    const order = await closedOrder(w.anna, (await newCustomer(w)).id, w.second.id);
    const token = tokenOf(order.formUrl);
    const first = await post(w, 'inspect', { token }).expect(200);
    expect(first.body.items[0]).toHaveProperty('logoKey', null);
    expect(first.body.pendingPartnerData).toBe(false);
    await post(w, 'submit', { token, answers: answers() }).expect(200);
    expect((await w.anna.client.get(`/orders/${order.id}`)).body.formPending).toBe(false);
    await w.anna.client.put(`/orders/${order.id}/partner`).send({ includesPartner: true }).expect(200);
    const pending = await post(w, 'inspect', { token }).expect(200);
    expect(pending.body).toMatchObject({ includesPartner: true, pendingPartnerData: true });
    expect((await w.anna.client.get(`/orders/${order.id}`)).body.formPending).toBe(true);
    await pay(w, w.anna, order.id, PARTNER_CASH).then((r) => expect(r.status).toBe(201));
    const paid = await post(w, 'inspect', { token }).expect(200);
    expect(paid.body).toMatchObject({ status: 'PAYMENT_REVIEW', pendingPartnerData: true });
    await post(w, 'lookup', { token, kind: 'CEP', value: '01310100' }).then((r) => expect(r.status).not.toBe(410));
    await post(w, 'submit', { token, answers: answers({ includesPartner: true, partner: person() }) }).expect(200);
    expect((await w.anna.client.get(`/orders/${order.id}`)).body.formPending).toBe(false);
    await post(w, 'inspect', { token }).expect(410);
    await post(w, 'submit', { token, answers: answers({ includesPartner: true, partner: person() }) }).expect(410);
  });

  it('pagamento parcial trava o sócio mesmo antes de pago (PAYMENT registrado)', async () => {
    const order = await closedOrder(w.anna, (await newCustomer(w)).id, w.second.id);
    await pay(w, w.cashier, order.id, 10_000).then((r) => expect(r.status).toBe(201));
    const token = tokenOf(order.formUrl);
    const view = await post(w, 'inspect', { token }).expect(200);
    expect(view.body).toMatchObject({ status: 'CLOSED', partnerLocked: true });
    await post(w, 'submit', { token, answers: answers({ includesPartner: true, partner: person() }) }).expect(409);
    await post(w, 'submit', { token, answers: answers() }).expect(200);
  });

  it('expiração: link vale 7 dias a partir do fechamento; cancelado também deixa de valer', async () => {
    const order = await closedOrder(w.anna, (await newCustomer(w)).id, w.second.id);
    const token = tokenOf(order.formUrl);
    await post(w, 'inspect', { token }).expect(200);
    await w.ctx.prisma.order.update({ where: { id: order.id }, data: { formExpiresAt: new Date(Date.now() - 1000) } });
    const expired = await post(w, 'inspect', { token }).expect(410);
    expect(expired.body.code).toBe('ORDER_FORM_INVALID');
    await post(w, 'submit', { token, answers: answers() }).expect(410);
    await post(w, 'lookup', { token, kind: 'CEP', value: '01310100' }).expect(410);

    const other = await closedOrder(w.anna, (await newCustomer(w)).id, w.second.id);
    const otherToken = tokenOf(other.formUrl);
    const req = await w.anna.client.post(`/orders/${other.id}/cancellation-requests`).send({ kind: 'TOTAL', reason: 'Desistência' }).expect(201);
    await w.admin.client.post(`/approvals/cancellations/${req.body.id}/decision`).send({ approve: true }).expect(200);
    await post(w, 'inspect', { token: otherToken }).expect(410);
  });

  it('venda direta do caixa já nasce com link de 7 dias', async () => {
    const customer = await newCustomer(w);
    const res = await w.cashier.client.post('/orders').send({ customerId: customer.id, direct: true, items: [{ productId: w.second.id, condition: 'CASH' }] }).expect(201);
    expect(res.body.formUrl).not.toBeNull();
    const days = (new Date(res.body.formExpiresAt).getTime() - new Date(res.body.closedAt).getTime()) / 86_400_000;
    expect(days).toBeCloseTo(7, 3);
  });

  describe('consulta de CEP e CNPJ', () => {
    afterEach(() => vi.unstubAllGlobals());
    const json = (status: number, body: unknown) =>
      vi.fn<(url: string) => Promise<Response>>(() => Promise.resolve(new Response(JSON.stringify(body), { status })));

    it('CEP (ViaCEP) e CNPJ (BrasilAPI) normalizados; exige token válido', async () => {
      const order = await closedOrder(w.anna, (await newCustomer(w)).id, w.second.id);
      const token = tokenOf(order.formUrl);
      const cep = json(200, { cep: '01310-100', logradouro: 'Avenida Paulista', complemento: 'lado ímpar', bairro: 'Bela Vista', localidade: 'São Paulo', uf: 'SP' });
      vi.stubGlobal('fetch', cep);
      const ok = await post(w, 'lookup', { token, kind: 'CEP', value: '01310-100' }).expect(200);
      expect(cep.mock.calls[0]?.[0]).toBe('https://viacep.com.br/ws/01310100/json/');
      expect(ok.body).toEqual({
        kind: 'CEP',
        address: { zipCode: '01310100', street: 'Avenida Paulista', number: null, complement: 'lado ímpar', district: 'Bela Vista', city: 'São Paulo', state: 'SP' },
      });
      const cnpj = generateCnpj();
      const brasil = json(200, { cnpj, razao_social: 'Empresa Consultada SA', nome_fantasia: 'Consultada', descricao_situacao_cadastral: 'ATIVA', cep: '01310100', logradouro: 'AV PAULISTA', numero: '1000', complemento: '', bairro: 'BELA VISTA', municipio: 'SAO PAULO', uf: 'SP' });
      vi.stubGlobal('fetch', brasil);
      const company = await post(w, 'lookup', { token, kind: 'CNPJ', value: cnpj }).expect(200);
      expect(brasil.mock.calls[0]?.[0]).toBe(`https://brasilapi.com.br/api/cnpj/v1/${cnpj}`);
      expect(company.body).toMatchObject({
        kind: 'CNPJ',
        company: { document: cnpj, legalName: 'Empresa Consultada SA', tradeName: 'Consultada', registrationStatus: 'ATIVA', address: { zipCode: '01310100', number: '1000', complement: null, state: 'SP' } },
      });
      const fetched = vi.fn();
      vi.stubGlobal('fetch', fetched);
      await post(w, 'lookup', { token: 'z'.repeat(30), kind: 'CEP', value: '01310100' }).expect(410);
      expect(fetched).not.toHaveBeenCalled();
    });

    it('não achou: 404; serviço fora do ar ou lento: 503; valor inválido: 422', async () => {
      const order = await closedOrder(w.anna, (await newCustomer(w)).id, w.second.id);
      const token = tokenOf(order.formUrl);
      vi.stubGlobal('fetch', json(200, { erro: true }));
      expect((await post(w, 'lookup', { token, kind: 'CEP', value: '99999999' }).expect(404)).body.code).toBe('NOT_FOUND');
      vi.stubGlobal('fetch', json(404, { message: 'CNPJ não encontrado' }));
      await post(w, 'lookup', { token, kind: 'CNPJ', value: generateCnpj() }).expect(404);
      vi.stubGlobal('fetch', json(500, {}));
      expect((await post(w, 'lookup', { token, kind: 'CEP', value: '01310100' }).expect(503)).body.code).toBe('SERVICE_UNAVAILABLE');
      vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new DOMException('timeout', 'TimeoutError'))));
      await post(w, 'lookup', { token, kind: 'CNPJ', value: generateCnpj() }).expect(503);
      await post(w, 'lookup', { token, kind: 'CEP', value: '123' }).expect(422);
      await post(w, 'lookup', { token, kind: 'CNPJ', value: '11111111111111' }).expect(422);
    });

    it('limite de 60/h por token: depois disso 429 sem chamar o serviço', async () => {
      const order = await closedOrder(w.anna, (await newCustomer(w)).id, w.second.id);
      const token = tokenOf(order.formUrl);
      const spy = json(200, { logradouro: 'Rua', localidade: 'X', uf: 'SP' });
      vi.stubGlobal('fetch', spy);
      for (let i = 0; i < 60; i += 1) await post(w, 'lookup', { token, kind: 'CEP', value: '01310100' }).expect(200);
      const blocked = await post(w, 'lookup', { token, kind: 'CEP', value: '01310100' }).expect(429);
      expect(blocked.body.code).toBe('RATE_LIMITED');
      expect(spy).toHaveBeenCalledTimes(60);
      // o limite do lookup não consome o do inspect/submit (20/h por token)
      await post(w, 'inspect', { token }).expect(200);
    });
  });

  it('excesso de tentativas por token: 429', async () => {
    const order = await closedOrder(w.anna, (await newCustomer(w)).id, w.second.id);
    const token = tokenOf(order.formUrl);
    let last = 200;
    for (let i = 0; i < 25 && last !== 429; i += 1) last = (await post(w, 'inspect', { token })).status;
    expect(last).toBe(429);
  });

  it('limite por IP é folgado (300/h): quem divide o Wi-Fi do evento não é bloqueado cedo; passou disso, 429', async () => {
    await w.ctx.app.get(RateLimitService).resetPrefix('order-form:ip');
    const statuses: number[] = [];
    for (let i = 0; i < 260; i += 1) {
      statuses.push((await post(w, 'inspect', { token: `${i.toString(16).padStart(8, '0')}${'a'.repeat(40)}` })).status);
    }
    expect(statuses.every((code) => code === 410)).toBe(true);
    let last = 410;
    for (let i = 0; i < 80 && last !== 429; i += 1) {
      last = (await post(w, 'inspect', { token: `${(i + 1000).toString(16)}${'b'.repeat(40)}` })).status;
    }
    expect(last).toBe(429);
  });
});
