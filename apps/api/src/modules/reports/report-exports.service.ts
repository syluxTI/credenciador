import { Injectable } from '@nestjs/common';
import {
  type ExportDataset,
  type ReportPeriod,
  PAYMENT_METHOD_LABELS,
  ORDER_STATUS_LABELS,
  maskDocument,
  splitInvoice,
} from '@credenciador/shared';
import type { Request } from 'express';
import type { AuthUser } from '../../common/auth/auth.types.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { formatOrEmpty, readContractAnswers } from '../contracts/contract-answers.js';
import { readInvoiceParty } from '../orders/order-support.js';
import { AuditService } from '../audit/audit.service.js';
import { inRange, instantInRange, localDate, type ReportContext } from './report-context.js';
import { netCents, ReportMetricsService } from './report-metrics.service.js';
import { ReportsService } from './reports.service.js';

type Cell = string | number | boolean | Date | null | undefined;

/** Neutraliza células que o Excel leria como fórmula (começam com = + - @ tab ou CR). */
export const neutralizeCsvCell = (value: string): string => (/^[=+\-@\t\r]/.test(value) ? `'${value}` : value);

const csvCell = (value: string): string => {
  const safe = neutralizeCsvCell(value);
  return /[;"\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};

const money = (cents: number): string => (cents / 100).toFixed(2).replace('.', ',');
const text = (cell: Cell): string => (cell === null || cell === undefined ? '' : cell instanceof Date ? cell.toISOString() : String(cell));
const dateOnly = (value: Date): string => value.toISOString().slice(0, 10);

/** CSV UTF-8 com BOM, separador ";". Valores monetários já chegam formatados (texto) pelo chamador. */
export function toCsv(header: string[], rows: Cell[][]): string {
  const lines = [header, ...rows].map((row) => row.map((cell) => csvCell(text(cell))).join(';'));
  return '﻿' + lines.join('\r\n') + '\r\n';
}

@Injectable()
export class ReportExportsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly reports: ReportsService,
    private readonly metrics: ReportMetricsService,
  ) {}

  async export(dataset: ExportDataset, period: ReportPeriod, actor: AuthUser, request: Request): Promise<string> {
    const ctx = await this.reports.context(period);
    const csv = await this.build(dataset, ctx);
    await this.audit.record({
      action: 'report.exported',
      outcome: 'SUCCESS',
      actor: { userId: actor.id, roles: actor.roles, label: actor.name },
      entityType: 'report',
      metadata: { dataset, period },
      request,
    });
    return csv;
  }

  private build(dataset: ExportDataset, ctx: ReportContext): Promise<string> {
    switch (dataset) {
      case 'participants':
        return this.participants(ctx, false);
      case 'active-participants':
        return this.participants(ctx, true);
      case 'checkins':
        return this.checkins(ctx);
      case 'incidents':
        return this.incidents(ctx);
      case 'orders':
        return this.orders(ctx);
      case 'payments':
        return this.payments(ctx);
      case 'invoices':
        return this.invoices(ctx);
      case 'sales-by-seller':
        return this.salesBySeller(ctx);
      case 'staff-access':
        return this.staffAccess(ctx);
      case 'whatsapp-contacts':
        return this.whatsappContacts(ctx);
      case 'contract-data':
        return this.contractData(ctx);
    }
  }

  private async participants(ctx: ReportContext, onlyActive: boolean): Promise<string> {
    const tickets = await this.prisma.ticket.findMany({
      where: { eventId: ctx.event.id },
      select: {
        status: true,
        origin: true,
        category: { select: { name: true } },
        customer: { select: { name: true, document: true, email: true, phone: true, company: true, jobTitle: true } },
        validations: { where: { outcome: 'APPROVED' }, select: { eventDay: true } },
      },
      orderBy: { createdAt: 'asc' },
    });
    const rows = tickets
      .filter((t) => !onlyActive || t.validations.some((v) => inRange(dateOnly(v.eventDay), ctx.range)))
      .map((t) => [
        t.customer.name,
        maskDocument(t.customer.document),
        t.customer.email,
        t.customer.phone,
        t.customer.company,
        t.customer.jobTitle,
        t.category?.name,
        t.origin === 'SALE' ? 'Venda' : 'Cortesia',
        t.status,
        t.validations.map((v) => dateOnly(v.eventDay)).join(' '),
      ]);
    return toCsv(['Nome', 'Documento', 'E-mail', 'Telefone', 'Empresa', 'Cargo', 'Categoria', 'Origem', 'Situação', 'Dias com check-in'], rows);
  }

  private async checkins(ctx: ReportContext): Promise<string> {
    const rows = await this.prisma.ticketValidation.findMany({
      where: { eventId: ctx.event.id },
      orderBy: { createdAt: 'asc' },
      select: {
        eventDay: true,
        outcome: true,
        method: true,
        entryPoint: true,
        createdAt: true,
        validatedBy: { select: { displayName: true } },
        ticketId: true,
        ticket: { select: { customer: { select: { name: true } }, category: { select: { name: true } } } },
      },
    });
    // Primeira etiqueta impressa de cada ingresso.
    const firstPrints = await this.prisma.badgeLabelPrint.groupBy({
      by: ['ticketId'],
      where: { eventId: ctx.event.id },
      _min: { printedAt: true },
    });
    const printedAt = new Map(firstPrints.map((p) => [p.ticketId, p._min.printedAt]));
    const fmt = (d: Date | null | undefined): string =>
      d ? d.toLocaleString('pt-BR', { timeZone: ctx.timezone }) : '';
    return toCsv(
      ['Dia', 'Hora', 'Participante', 'Categoria', 'Resultado', 'Método', 'Entrada', 'Credenciador', 'Etiqueta impressa em'],
      rows
        .filter((r) => inRange(dateOnly(r.eventDay), ctx.range))
        .map((r) => [
          dateOnly(r.eventDay),
          r.createdAt.toLocaleTimeString('pt-BR', { timeZone: ctx.timezone }),
          r.ticket.customer.name,
          r.ticket.category?.name,
          r.outcome,
          r.method,
          r.entryPoint,
          r.validatedBy.displayName,
          fmt(printedAt.get(r.ticketId)),
        ]),
    );
  }

  private async incidents(ctx: ReportContext): Promise<string> {
    const rows = await this.prisma.checkinIncident.findMany({
      where: { eventId: ctx.event.id },
      orderBy: { createdAt: 'asc' },
      select: { eventDay: true, kind: true, personName: true, note: true, entryPoint: true, createdAt: true, reportedBy: { select: { displayName: true } } },
    });
    return toCsv(
      ['Dia', 'Tipo', 'Pessoa', 'Observação', 'Entrada', 'Registrado por', 'Quando'],
      rows
        .filter((r) => inRange(dateOnly(r.eventDay), ctx.range))
        .map((r) => [dateOnly(r.eventDay), r.kind, r.personName, r.note, r.entryPoint, r.reportedBy.displayName, r.createdAt]),
    );
  }

  private async orders(ctx: ReportContext): Promise<string> {
    const rows = await this.prisma.order.findMany({
      where: { eventId: ctx.event.id },
      orderBy: { number: 'asc' },
      select: {
        number: true,
        status: true,
        channel: true,
        totalCents: true,
        refundedCents: true,
        closedAt: true,
        paidAt: true,
        customer: { select: { name: true } },
        seller: { select: { displayName: true } },
        items: { select: { product: { select: { name: true } } } },
      },
    });
    return toCsv(
      ['Número', 'Situação', 'Canal', 'Participante', 'Vendedor', 'Produtos', 'Total (R$)', 'Estornado (R$)', 'Fechado em', 'Pago em'],
      rows
        .filter((r) => instantInRange(r.closedAt, ctx) || instantInRange(r.paidAt, ctx))
        .map((r) => [
          r.number,
          ORDER_STATUS_LABELS[r.status],
          r.channel,
          r.customer.name,
          r.seller?.displayName ?? 'Sem credenciamento',
          r.items.map((i) => i.product.name).join(' + '),
          money(r.totalCents),
          money(r.refundedCents),
          r.closedAt,
          r.paidAt,
        ]),
    );
  }

  private async payments(ctx: ReportContext): Promise<string> {
    const rows = await this.prisma.payment.findMany({
      where: { order: { eventId: ctx.event.id }, rejectedAt: null },
      orderBy: { createdAt: 'asc' },
      select: {
        method: true,
        amountCents: true,
        installments: true,
        acquirer: true,
        transactionId: true,
        payerName: true,
        reconciliation: true,
        createdAt: true,
        order: { select: { number: true } },
        registeredBy: { select: { displayName: true } },
      },
    });
    return toCsv(
      ['Pedido', 'Forma', 'Valor (R$)', 'Parcelas', 'Adquirente', 'ID da transação', 'Pagador', 'Conferência', 'Registrado por', 'Quando'],
      rows
        .filter((r) => instantInRange(r.createdAt, ctx))
        .map((r) => [
          r.order.number,
          PAYMENT_METHOD_LABELS[r.method],
          money(r.amountCents),
          r.installments,
          r.acquirer,
          r.transactionId,
          r.payerName,
          r.reconciliation,
          r.registeredBy.displayName,
          r.createdAt,
        ]),
    );
  }

  /**
   * NF: uma linha por pedido pago, com a divisão 80% produto / 20% ISS.
   * Só ADMIN (auditado em report.exported). O tomador vem do formulário de fechamento, com documento completo,
   * porque a nota exige o documento inteiro. Sem formulário, usa o participante e marca a linha.
   */
  private async invoices(ctx: ReportContext): Promise<string> {
    const rows = await this.prisma.order.findMany({
      where: { eventId: ctx.event.id, status: { in: ['PAID', 'CONTRACT_SIGNED'] } },
      orderBy: { paidAt: 'asc' },
      select: {
        number: true,
        totalCents: true,
        refundedCents: true,
        paidAt: true,
        customer: { select: { name: true, document: true, company: true, companyDocument: true } },
        contractForm: { select: { answers: true } },
      },
    });
    return toCsv(
      [
        'Pedido', 'Pago em', 'Tomador', 'Documento do tomador', 'Tipo', 'E-mail', 'Telefone', 'CEP', 'Endereço', 'Número',
        'Complemento', 'Bairro', 'Cidade', 'UF', 'Dados de faturamento', 'Total (R$)', 'Produto 80% (R$)', 'ISS 20% (R$)',
      ],
      rows
        .filter((r) => instantInRange(r.paidAt, ctx))
        .map((r) => {
          const net = Math.max(0, r.totalCents - r.refundedCents);
          const split = splitInvoice(net);
          const party = readInvoiceParty(r.contractForm?.answers);
          const name = party ? party.name : r.customer.name;
          const document = party ? party.document : (r.customer.companyDocument ?? r.customer.document);
          return [
            r.number,
            r.paidAt && localDate(r.paidAt, ctx.timezone),
            name,
            document,
            party?.company ? 'Empresa' : 'Pessoa',
            party?.email ?? '',
            party?.phone ?? '',
            party?.zipCode ?? '',
            party?.street ?? '',
            party?.number ?? '',
            party?.complement ?? '',
            party?.district ?? '',
            party?.city ?? '',
            party?.state ?? '',
            party ? 'Formulário' : 'SEM DADOS DE FATURAMENTO',
            money(net),
            money(split.productCents),
            money(split.serviceCents),
          ];
        }),
    );
  }

  /** Base para comissão: só valores pagos por pessoa (as regras de comissão não estão no app). */
  private async salesBySeller(ctx: ReportContext): Promise<string> {
    const orders = await this.metrics.loadOrders(ctx.event.id, null);
    const paid = this.metrics.paidIn(orders, ctx);
    const users = await this.prisma.user.findMany({
      where: { id: { in: [...new Set(paid.map((o) => o.sellerId).filter((id): id is string => Boolean(id)))] } },
      select: { id: true, name: true, teamName: true, status: true, leader: { select: { displayName: true } } },
    });
    const byUser = new Map(users.map((u) => [u.id, u]));
    const totals = new Map<string | null, { orders: number; items: number; cents: number }>();
    for (const order of paid) {
      const row = totals.get(order.sellerId) ?? { orders: 0, items: 0, cents: 0 };
      row.orders += 1;
      row.items += order.items.length;
      row.cents += netCents(order);
      totals.set(order.sellerId, row);
    }
    return toCsv(
      ['Vendedor', 'Time', 'Líder', 'Situação', 'Pedidos pagos', 'Itens', 'Valor pago (R$)'],
      [...totals.entries()]
        .sort((a, b) => b[1].cents - a[1].cents)
        .map(([id, row]) => {
          const user = id ? byUser.get(id) : undefined;
          return [user?.name ?? 'Sem credenciamento', user?.teamName, user?.leader?.displayName, user?.status, row.orders, row.items, money(row.cents)];
        }),
    );
  }

  /** Diárias: primeiro e último acesso por pessoa e dia. */
  private async staffAccess(ctx: ReportContext): Promise<string> {
    const rows = await this.prisma.staffAccessDay.findMany({
      orderBy: [{ day: 'asc' }, { firstSeenAt: 'asc' }],
      select: { day: true, firstSeenAt: true, lastSeenAt: true, device: true, user: { select: { name: true, teamName: true, roles: true } } },
    });
    return toCsv(
      ['Dia', 'Pessoa', 'Time', 'Perfis', 'Primeiro acesso', 'Último acesso', 'Aparelho'],
      rows
        .filter((r) => inRange(dateOnly(r.day), ctx.range))
        .map((r) => [dateOnly(r.day), r.user.name, r.user.teamName, r.user.roles.join(' '), r.firstSeenAt, r.lastSeenAt, r.device]),
    );
  }

  private async whatsappContacts(ctx: ReportContext): Promise<string> {
    const rows = await this.prisma.whatsappContact.findMany({
      where: { customer: { tickets: { some: { eventId: ctx.event.id } } } },
      orderBy: { createdAt: 'asc' },
      select: { createdAt: true, customer: { select: { name: true } }, user: { select: { displayName: true } }, template: { select: { name: true } } },
    });
    return toCsv(
      ['Quando', 'Participante', 'Enviado por', 'Modelo'],
      rows.filter((r) => instantInRange(r.createdAt, ctx)).map((r) => [r.createdAt, r.customer.name, r.user.displayName, r.template?.name]),
    );
  }

  /**
   * Dados de contrato: uma linha por pedido com formulário enviado (sem cancelados), com CNPJ e CPFs COMPLETOS
   * (exceção formal, como a NF: o contrato exige o número inteiro). Só ADMIN; auditado em report.exported.
   */
  private async contractData(ctx: ReportContext): Promise<string> {
    const rows = await this.prisma.order.findMany({
      where: { eventId: ctx.event.id, status: { not: 'CANCELED' }, contractForm: { isNot: null } },
      orderBy: { number: 'asc' },
      select: {
        number: true,
        status: true,
        totalCents: true,
        includesPartner: true,
        includesSecondSeat: true,
        customer: { select: { name: true } },
        seller: { select: { displayName: true } },
        items: { select: { product: { select: { name: true } } }, orderBy: { createdAt: 'asc' } },
        partner: { select: { fullName: true, document: true, jobTitle: true, email: true, phone: true } },
        contractForm: { select: { answers: true, submittedAt: true, updatedAt: true } },
      },
    });
    const yesNo = (value: boolean): string => (value ? 'sim' : 'não');
    return toCsv(
      [
        'pedido', 'status', 'cliente', 'vendedor', 'valor_total', 'enviado_em', 'atualizado_em', 'razao_social', 'cnpj', 'cep',
        'rua', 'numero', 'complemento', 'bairro', 'cidade', 'uf', 'representante', 'cpf_representante', 'cargo_representante',
        'email_representante', 'telefone_representante', 'tem_socio', 'socio', 'cpf_socio', 'cargo_socio', 'email_socio',
        'telefone_socio', 'produtos', 'segunda_cadeira',
      ],
      rows.map((r) => {
        const a = readContractAnswers(r.contractForm?.answers, r.partner);
        const partner = r.includesPartner ? a.partner : null;
        return [
          r.number,
          ORDER_STATUS_LABELS[r.status],
          r.customer.name,
          r.seller?.displayName ?? '',
          money(r.totalCents),
          r.contractForm && localDate(r.contractForm.submittedAt, ctx.timezone),
          r.contractForm && localDate(r.contractForm.updatedAt, ctx.timezone),
          a.legalName,
          formatOrEmpty(a.companyDocument),
          a.zipCode,
          a.street,
          a.number,
          a.complement,
          a.district,
          a.city,
          a.state,
          a.representative.fullName,
          formatOrEmpty(a.representative.document),
          a.representative.jobTitle,
          a.representative.email,
          a.representative.phone,
          yesNo(r.includesPartner),
          partner?.fullName,
          formatOrEmpty(partner?.document ?? null),
          partner?.jobTitle,
          partner?.email,
          partner?.phone,
          r.items.map((i) => i.product.name).join(' + '),
          yesNo(r.includesSecondSeat),
        ];
      }),
    );
  }
}
