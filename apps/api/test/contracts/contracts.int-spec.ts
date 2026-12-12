/* eslint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-explicit-any -- o corpo das respostas do supertest é `any`; os testes o inspecionam livremente */
import { formatDocument } from '@credenciador/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { generateCnpj, generateCpf } from '../../src/cli/document-generator.js';
import { anonymous } from '../helpers/index.js';
import { closedOrder, createSalesWorld, newCustomer, pay, type SalesWorld } from '../orders/sales-fixtures.js';

const tokenOf = (formUrl: string): string => formUrl.split('#')[1] as string;
const ADDRESS = { zipCode: '01310-100', street: 'Rua de Teste', number: '100', complement: 'Sala 2', district: 'Centro', city: 'São Paulo', state: 'SP' };

interface Docs {
  cnpj: string;
  cpf: string;
}

describe('contratos: consulta e exportação dos dados de contrato', () => {
  let w: SalesWorld;
  const ids: Record<string, { id: string; number: number; docs?: Docs }> = {};

  beforeAll(async () => {
    w = await createSalesWorld();
    const submit = async (formUrl: string, legalName: string, docs: Docs) => {
      await anonymous(w.ctx)
        .post('/public/order-form/submit')
        .send({
          token: tokenOf(formUrl),
          answers: {
            company: { document: docs.cnpj, legalName, address: ADDRESS },
            representative: { fullName: 'Rita Representante', document: docs.cpf, jobTitle: 'Diretora', email: 'rita@exemplo.test', phone: '(11) 98765-4321' },
            includesPartner: false,
            acceptsTerms: true,
          },
        })
        .expect(200);
    };
    const make = async (key: string, customerName: string, opts: { form?: string; pay?: boolean } = {}) => {
      const customer = await newCustomer(w, { name: customerName });
      const order = await closedOrder(w.anna, customer.id, w.second.id);
      let docs: Docs | undefined;
      if (opts.form) {
        docs = { cnpj: generateCnpj(), cpf: generateCpf() };
        await submit(order.formUrl, opts.form, docs);
      }
      if (opts.pay) {
        await pay(w, w.cashier, order.id, order.totalCents, { confirmDuplicate: true }).then((res) => expect(res.status).toBe(201));
      }
      ids[key] = { id: order.id, number: order.number, docs };
    };
    await make('semForm', 'Cliente Sem Formulario');
    await make('naoPago', 'Cliente Nao Pago', { form: 'Alfa Comercio Ltda' });
    await make('pago', 'Cliente Pago', { form: 'Beta Servicos Ltda', pay: true });
    await make('assinado', 'Cliente Assinado', { form: 'Gama Industria Ltda', pay: true });
    await make('socio', 'Cliente Socio', { form: 'Delta Socios Ltda' });
    await make('cancelado', 'Cliente Cancelado', { form: 'Omega Cancelada Ltda' });
    await w.ctx.prisma.order.update({ where: { id: ids['assinado']!.id }, data: { status: 'CONTRACT_SIGNED', contractSignedAt: new Date() } });
    await w.anna.client.put(`/orders/${ids['socio']!.id}/partner`).send({ includesPartner: true }).expect(200);
    await w.ctx.prisma.order.update({ where: { id: ids['cancelado']!.id }, data: { status: 'CANCELED', canceledAt: new Date() } });
    await w.anna.client.post('/orders').send({ customerId: (await newCustomer(w)).id, items: [{ productId: w.second.id, condition: 'CASH' }] }).expect(201);
  });
  afterAll(async () => {
    await w.ctx.close();
  });

  const stageOf = (items: any[], key: string): string => items.find((i) => i.orderId === ids[key]!.id)?.stage;

  it('lista: etapas calculadas, sem aberto nem cancelado, mais recente primeiro; só ADMIN', async () => {
    const res = await w.admin.client.get('/contracts?pageSize=50').expect(200);
    expect(res.body.items).toHaveLength(5);
    expect(stageOf(res.body.items, 'semForm')).toBe('AWAITING_FORM');
    expect(stageOf(res.body.items, 'naoPago')).toBe('AWAITING_PAYMENT');
    expect(stageOf(res.body.items, 'pago')).toBe('READY');
    expect(stageOf(res.body.items, 'assinado')).toBe('SIGNED');
    expect(stageOf(res.body.items, 'socio')).toBe('AWAITING_FORM'); // sócio marcado sem os dados dele
    expect(res.body.items.some((i: any) => i.orderId === ids['cancelado']!.id)).toBe(false);
    expect(res.body.counts).toEqual({ AWAITING_FORM: 2, AWAITING_PAYMENT: 1, READY: 1, SIGNED: 1 });
    const numbers = res.body.items.map((i: any) => i.orderNumber);
    expect(numbers).toEqual([...numbers].sort((a: number, b: number) => b - a));
    const item = res.body.items.find((i: any) => i.orderId === ids['pago']!.id);
    expect(item).toMatchObject({ companyLegalName: 'Beta Servicos Ltda', representativeName: 'Rita Representante', customerName: 'Cliente Pago', sellerDisplayName: 'Anna V.' });
    expect(res.body.items.find((i: any) => i.orderId === ids['semForm']!.id)).toMatchObject({ companyLegalName: null, formSubmittedAt: null });
    for (const who of [w.anna, w.leader, w.cashier]) await who.client.get('/contracts').expect(403);
  });

  it('filtro por etapa e busca (nº, cliente, razão social); counts ignoram o filtro de etapa e respeitam a busca', async () => {
    const stage = await w.admin.client.get('/contracts?stage=READY').expect(200);
    expect(stage.body.items.map((i: any) => i.orderId)).toEqual([ids['pago']!.id]);
    expect(stage.body.total).toBe(1);
    expect(stage.body.counts.AWAITING_FORM).toBe(2);

    const byCompany = await w.admin.client.get('/contracts?q=alfa com').expect(200);
    expect(byCompany.body.items.map((i: any) => i.orderId)).toEqual([ids['naoPago']!.id]);
    expect(byCompany.body.counts).toEqual({ AWAITING_FORM: 0, AWAITING_PAYMENT: 1, READY: 0, SIGNED: 0 });

    const byCustomer = await w.admin.client.get('/contracts?q=cliente socio').expect(200);
    expect(byCustomer.body.items.map((i: any) => i.orderId)).toEqual([ids['socio']!.id]);

    const byNumber = await w.admin.client.get(`/contracts?q=${ids['assinado']!.number}`).expect(200);
    expect(byNumber.body.items.map((i: any) => i.orderId)).toEqual([ids['assinado']!.id]);

    const page = await w.admin.client.get('/contracts?pageSize=2&page=2').expect(200);
    expect(page.body).toMatchObject({ page: 2, pageSize: 2, total: 5, totalPages: 3 });
    expect(page.body.items).toHaveLength(2);
  });

  it('contract-data: documentos mascarados e escopo do pedido', async () => {
    const order = ids['pago']!;
    const res = await w.anna.client.get(`/orders/${order.id}/contract-data`).expect(200);
    expect(res.body).toMatchObject({
      orderId: order.id,
      orderNumber: order.number,
      company: { legalName: 'Beta Servicos Ltda', address: { zipCode: '01310100', street: 'Rua de Teste', complement: 'Sala 2', state: 'SP' } },
      representative: { fullName: 'Rita Representante', jobTitle: 'Diretora', email: 'rita@exemplo.test' },
      partner: null,
      includesSecondSeat: false,
    });
    expect(res.body.company.documentMasked).toContain('*');
    expect(res.body.representative.documentMasked).toContain('*');
    expect(JSON.stringify(res.body)).not.toContain(order.docs!.cnpj);
    expect(JSON.stringify(res.body)).not.toContain(order.docs!.cpf);
    await w.leader.client.get(`/orders/${order.id}/contract-data`).expect(200);
    await w.admin.client.get(`/orders/${order.id}/contract-data`).expect(200);
    await w.carla.client.get(`/orders/${order.id}/contract-data`).expect(404);
  });

  it('contract-data: 404 sem formulário enviado', async () => {
    await w.admin.client.get(`/orders/${ids['semForm']!.id}/contract-data`).expect(404);
  });

  it('reveal: só ADMIN, devolve documentos completos e audita sem os números', async () => {
    const order = ids['pago']!;
    for (const who of [w.anna, w.leader, w.cashier]) await who.client.post(`/orders/${order.id}/contract-data/reveal`).expect(403);
    expect(await w.ctx.prisma.auditLog.count({ where: { action: 'order.contract_data_revealed' } })).toBe(0);
    const res = await w.admin.client.post(`/orders/${order.id}/contract-data/reveal`).expect(200);
    expect(res.body).toEqual({
      companyDocument: formatDocument(order.docs!.cnpj),
      representativeDocument: formatDocument(order.docs!.cpf),
      partnerDocument: null,
    });
    const logs = await w.ctx.prisma.auditLog.findMany({ where: { action: 'order.contract_data_revealed', entityId: order.id } });
    expect(logs).toHaveLength(1);
    expect(JSON.stringify(logs[0])).not.toContain(order.docs!.cnpj);
    expect(JSON.stringify(logs[0])).not.toContain(order.docs!.cpf);
  });

  it('exportação: cabeçalho exato, documentos completos formatados, cancelado e sem formulário fora, auditada', async () => {
    await w.anna.client.get('/reports/export/contract-data?period=ALL').expect(403);
    const res = await w.admin.client.get('/reports/export/contract-data?period=ALL').expect(200);
    expect(res.headers['content-disposition']).toContain('mirante-contract-data-all.csv');
    const text: string = res.text;
    expect(text.charCodeAt(0)).toBe(0xfeff);
    const lines = text.slice(1).trim().split('\r\n');
    expect(lines[0]).toBe(
      'pedido;status;cliente;vendedor;valor_total;enviado_em;atualizado_em;razao_social;cnpj;cep;rua;numero;complemento;bairro;cidade;uf;representante;cpf_representante;cargo_representante;email_representante;telefone_representante;tem_socio;socio;cpf_socio;cargo_socio;email_socio;telefone_socio;produtos;segunda_cadeira',
    );
    expect(lines).toHaveLength(5); // cabeçalho + naoPago, pago, assinado, socio
    const pago = lines.find((line) => line.startsWith(`${ids['pago']!.number};`))!.split(';');
    expect(pago[2]).toBe('Cliente Pago');
    expect(pago[3]).toBe('Anna V.');
    expect(pago[4]).toBe('500,00');
    expect(pago[7]).toBe('Beta Servicos Ltda');
    expect(pago[8]).toBe(formatDocument(ids['pago']!.docs!.cnpj));
    expect(pago[17]).toBe(formatDocument(ids['pago']!.docs!.cpf));
    expect(pago[21]).toBe('não');
    expect(pago[27]).toBe('Produto Beta');
    expect(pago[28]).toBe('não');
    const socio = lines.find((line) => line.startsWith(`${ids['socio']!.number};`))!.split(';');
    expect(socio[21]).toBe('sim');
    expect(text).not.toContain('Omega Cancelada');
    expect(text).not.toContain('*');
    expect(await w.ctx.prisma.auditLog.count({ where: { action: 'report.exported' } })).toBeGreaterThanOrEqual(1);
  });
});
