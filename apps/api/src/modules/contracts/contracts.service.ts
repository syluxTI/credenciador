import { Injectable } from '@nestjs/common';
import {
  buildPaginated,
  CONTRACT_STAGES,
  maskDocument,
  normalizeSearchText,
  type ContractData,
  type ContractDataDocuments,
  type ContractListItem,
  type ContractListResponse,
  type ContractStage,
  type ListContractsQuery,
} from '@credenciador/shared';
import type { Request } from 'express';
import { AppException } from '../../common/app-exception.js';
import type { AuthUser } from '../../common/auth/auth.types.js';
import { displayName } from '../../core/customer-view.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import { productLogoUrl } from '../files/product-logo-url.js';
import { EventsService } from '../events/events.service.js';
import { isFormPending, OrderViewService } from '../orders/order-view.service.js';
import { type ReadSigner, formatOrEmpty, readContractAnswers } from './contract-answers.js';

/** Pedidos que entram na lista de contratos: fechados em diante (nunca OPEN nem CANCELED). */
const CONTRACT_STATUSES = ['CLOSED', 'FORM_FILLED', 'PAYMENT_REVIEW', 'PAID', 'CONTRACT_SIGNED'] as const;
const PRE_PAYMENT_STATUSES = ['CLOSED', 'FORM_FILLED', 'PAYMENT_REVIEW'] as const;

/** Formulário com o que receber: não enviado, ou sócio marcado sem os dados dele (espelha isFormPending). */
const FORM_PENDING: Prisma.OrderWhereInput = {
  OR: [{ formFilledAt: null }, { includesPartner: true, partner: { is: null } }],
};

/** Etapa do contrato, calculada a partir do pedido. */
export function contractStageOf(row: {
  status: string;
  formFilledAt: Date | null;
  includesPartner: boolean;
  partner: unknown;
}): ContractStage {
  if (row.status === 'CONTRACT_SIGNED') return 'SIGNED';
  if (isFormPending(row)) return 'AWAITING_FORM';
  return row.status === 'PAID' ? 'READY' : 'AWAITING_PAYMENT';
}

function stageWhere(stage: ContractStage): Prisma.OrderWhereInput {
  switch (stage) {
    case 'SIGNED':
      return { status: 'CONTRACT_SIGNED' };
    case 'AWAITING_FORM':
      return { status: { in: ['CLOSED', 'FORM_FILLED', 'PAYMENT_REVIEW', 'PAID'] }, ...FORM_PENDING };
    case 'AWAITING_PAYMENT':
      return { status: { in: [...PRE_PAYMENT_STATUSES] }, NOT: FORM_PENDING };
    case 'READY':
      return { status: 'PAID', NOT: FORM_PENDING };
  }
}

const LIST_INCLUDE = {
  customer: { select: { id: true, name: true, company: true } },
  seller: { select: { displayName: true } },
  items: { include: { product: { select: { id: true, name: true, logoKey: true, logoFileId: true, logoLightFileId: true } } }, orderBy: { createdAt: 'asc' } },
  partner: { select: { orderId: true } },
  contractForm: { select: { answers: true, submittedAt: true } },
} satisfies Prisma.OrderInclude;

@Injectable()
export class ContractsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly events: EventsService,
    private readonly view: OrderViewService,
    private readonly audit: AuditService,
  ) {}

  async list(query: ListContractsQuery): Promise<ContractListResponse> {
    const event = await this.events.resolve();
    const base: Prisma.OrderWhereInput[] = [{ eventId: event.id }, { status: { in: [...CONTRACT_STATUSES] } }];
    if (query.q) base.push(this.searchWhere(query.q));
    const where: Prisma.OrderWhereInput = { AND: query.stage ? [...base, stageWhere(query.stage)] : base };

    const [rows, total, ...counted] = await Promise.all([
      this.prisma.order.findMany({
        where,
        include: LIST_INCLUDE,
        orderBy: [{ closedAt: { sort: 'desc', nulls: 'last' } }, { number: 'desc' }],
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
      this.prisma.order.count({ where }),
      ...CONTRACT_STAGES.map((stage) => this.prisma.order.count({ where: { AND: [...base, stageWhere(stage)] } })),
    ]);
    const counts = Object.fromEntries(CONTRACT_STAGES.map((stage, index) => [stage, counted[index] ?? 0])) as Record<ContractStage, number>;
    return { ...buildPaginated(rows.map((row) => this.listItem(row)), total, query.page, query.pageSize), counts };
  }

  private listItem(row: Prisma.OrderGetPayload<{ include: typeof LIST_INCLUDE }>): ContractListItem {
    const parsed = row.contractForm ? readContractAnswers(row.contractForm.answers) : null;
    const products = [...new Map(row.items.map((item) => [item.product.id, item.product])).values()];
    return {
      orderId: row.id,
      orderNumber: row.number,
      orderStatus: row.status,
      stage: contractStageOf(row),
      customerName: displayName(row.customer),
      sellerDisplayName: row.seller?.displayName ?? null,
      totalCents: row.totalCents,
      products: products.map((product) => ({
        id: product.id,
        name: product.name,
        logoKey: product.logoKey as ContractListItem['products'][number]['logoKey'],
        logoUrl: product.logoFileId ? productLogoUrl(product.logoFileId) : null,
        logoLightUrl: product.logoLightFileId ? productLogoUrl(product.logoLightFileId) : null,
      })),
      companyLegalName: parsed ? parsed.legalName || null : null,
      representativeName: parsed ? parsed.representative.fullName || null : null,
      includesPartner: row.includesPartner,
      closedAt: row.closedAt ? row.closedAt.toISOString() : null,
      formSubmittedAt: row.contractForm ? row.contractForm.submittedAt.toISOString() : null,
      paidAt: row.paidAt ? row.paidAt.toISOString() : null,
      contractSignedAt: row.contractSignedAt ? row.contractSignedAt.toISOString() : null,
    };
  }

  /** Nº do pedido (só dígitos), nome do cliente ou razão social informada no formulário. */
  private searchWhere(q: string): Prisma.OrderWhereInput {
    const term = q.trim().replace(/^#/, '');
    const or: Prisma.OrderWhereInput[] = [
      { customer: { nameSearch: { contains: normalizeSearchText(q) } } },
      { contractForm: { is: { answers: { path: ['company', 'legalName'], string_contains: term, mode: 'insensitive' } } } },
    ];
    if (/^\d{1,9}$/.test(term)) or.push({ number: Number(term) });
    return { OR: or };
  }

  // ── Dados de um pedido ────────────────────────────────────────────────────

  /** Pedido visível + respostas. 404 se o formulário ainda não foi enviado. */
  private async loadForm(orderId: string, user: AuthUser) {
    const order = await this.view.loadVisible(orderId, user);
    const form = await this.prisma.orderContractForm.findUnique({ where: { orderId } });
    if (!form) throw new AppException('NOT_FOUND', 404, 'O formulário deste pedido ainda não foi enviado.');
    const partnerRow: ReadSigner | null = order.partner
      ? {
          fullName: order.partner.fullName,
          document: order.partner.document,
          jobTitle: order.partner.jobTitle,
          email: order.partner.email,
          phone: order.partner.phone,
        }
      : null;
    return { order, form, answers: readContractAnswers(form.answers, partnerRow) };
  }

  async get(orderId: string, user: AuthUser): Promise<ContractData> {
    const { order, form, answers } = await this.loadForm(orderId, user);
    const mask = (signer: ReadSigner) => ({
      fullName: signer.fullName,
      documentMasked: signer.document ? maskDocument(signer.document) : null,
      jobTitle: signer.jobTitle,
      email: signer.email,
      phone: signer.phone,
    });
    return {
      orderId: order.id,
      orderNumber: order.number,
      submittedAt: form.submittedAt.toISOString(),
      updatedAt: form.updatedAt.toISOString(),
      company: {
        legalName: answers.legalName,
        documentMasked: answers.companyDocument ? maskDocument(answers.companyDocument) : '',
        address: {
          zipCode: answers.zipCode,
          street: answers.street,
          number: answers.number,
          complement: answers.complement,
          district: answers.district,
          city: answers.city,
          state: answers.state,
        },
      },
      representative: mask(answers.representative),
      partner: answers.partner ? mask(answers.partner) : null,
      includesSecondSeat: order.includesSecondSeat,
    };
  }

  /** Documentos completos por toque explícito do ADMIN; o registro de auditoria não leva os números. */
  async reveal(orderId: string, user: AuthUser, request: Request): Promise<ContractDataDocuments> {
    const { order, answers } = await this.loadForm(orderId, user);
    await this.audit.record({
      action: 'order.contract_data_revealed',
      outcome: 'SUCCESS',
      actor: { userId: user.id, roles: user.roles, label: user.name },
      entityType: 'order',
      entityId: order.id,
      metadata: { orderNumber: order.number },
      request,
    });
    return {
      companyDocument: formatOrEmpty(answers.companyDocument),
      representativeDocument: answers.representative.document ? formatOrEmpty(answers.representative.document) : null,
      partnerDocument: answers.partner?.document ? formatOrEmpty(answers.partner.document) : null,
    };
  }
}
