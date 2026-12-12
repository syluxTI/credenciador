import { Injectable } from '@nestjs/common';
import {
  buildWhatsappUrl,
  formatBRL,
  missingTemplateVariables,
  normalizeWhatsapp,
  renderTemplate,
  TEMPLATE_SUGGESTION_LABELS,
  UNNAMED_CUSTOMER_LABEL,
  type CreateWhatsappContactRequest,
  type TemplateSuggestion,
  type TemplateVariables,
  type WhatsappCompose,
  type WhatsappContactCreated,
} from '@credenciador/shared';
import { AppException } from '../../common/app-exception.js';
import type { AuthUser } from '../../common/auth/auth.types.js';
import { OrderAccessPolicy } from '../../core/access/order-access.policy.js';
import { OrderFormTokenService } from '../../core/order-form-token/order-form-token.service.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { EventsService } from '../events/events.service.js';
import { mostAdvancedOrder } from '../participants/negotiation.js';

/** Pedido fechado há mais que isso sem formulário preenchido pede o lembrete. */
const FORM_REMINDER_AFTER_MS = 30 * 60_000;

const orderSelect = {
  id: true,
  number: true,
  status: true,
  createdAt: true,
  closedAt: true,
  sellerId: true,
  createdById: true,
  totalCents: true,
  formNonce: true,
  seller: { select: { id: true, displayName: true } },
  items: {
    orderBy: { createdAt: 'asc' as const },
    select: {
      condition: true,
      unitPriceCents: true,
      product: { select: { name: true, seats: true, validUntil: true, maxInstallments: true } },
    },
  },
} as const;

type OrderRow = Prisma.OrderGetPayload<{ select: typeof orderSelect }>;

function formatDeadline(date: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat('pt-BR', { timeZone, day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(date);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  return `${get('day')}/${get('month')} às ${get('hour')}h${get('minute') === '00' ? '' : get('minute')}`;
}

@Injectable()
export class ComposeService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly events: EventsService,
    private readonly access: OrderAccessPolicy,
    private readonly formToken: OrderFormTokenService,
  ) {}

  async compose(customerId: string, orderId: string | undefined, user: AuthUser): Promise<WhatsappCompose> {
    const event = await this.events.resolve();
    const customer = await this.prisma.customer.findUnique({
      where: { id: customerId },
      select: { id: true, name: true, phone: true },
    });
    if (!customer) throw new AppException('NOT_FOUND', 404, 'Participante não encontrado.');

    const orders = await this.prisma.order.findMany({ where: { customerId, eventId: event.id }, select: orderSelect });
    const visible: typeof orders = [];
    for (const order of orders) if (await this.access.canView(user, order)) visible.push(order);

    let order: (typeof orders)[number] | null;
    if (orderId) {
      const found = orders.find((o) => o.id === orderId);
      if (!found) throw new AppException('NOT_FOUND', 404, 'Pedido não encontrado para este participante.');
      if (!visible.includes(found)) throw new AppException('FORBIDDEN', 403, 'Você não tem acesso a este pedido.');
      order = found;
    } else {
      order = mostAdvancedOrder(visible);
    }

    const today = this.events.today(event).date;
    const lastDay = event.days.map((d) => d.toISOString().slice(0, 10)).sort().at(-1);
    const hasPaid = orders.some((o) => o.status === 'PAYMENT_REVIEW' || o.status === 'PAID' || o.status === 'CONTRACT_SIGNED');
    const suggestion = this.suggest(order, hasPaid && !order, lastDay !== undefined && today > lastDay);

    const firstName = customer.name?.trim().split(/\s+/)[0] ?? '';
    const variables = this.variables(customer.name, order, event, user);
    const phone = customer.phone ? normalizeWhatsapp(customer.phone) : null;

    const templates = await this.prisma.messageTemplate.findMany({
      where: { isActive: true },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
    });
    const suggestedId = suggestion ? templates.find((t) => t.suggestion === suggestion)?.id : undefined;
    const composed = templates.map((t) => {
      const renderedText = renderTemplate(t.body, variables);
      const isSuggested = t.id === suggestedId;
      return {
        id: t.id,
        name: t.name,
        suggestion: t.suggestion,
        whenLabel: isSuggested ? 'Sugerido agora' : t.suggestion ? TEMPLATE_SUGGESTION_LABELS[t.suggestion] : null,
        isLocked: t.isLocked,
        isSuggested,
        renderedText,
        missingVariables: [...new Set(missingTemplateVariables(renderedText))],
        waUrl: phone ? buildWhatsappUrl(phone, renderedText) : null,
      };
    });
    composed.sort((a, b) => Number(b.isSuggested) - Number(a.isSuggested));

    const last = await this.prisma.whatsappContact.findFirst({
      where: { customerId },
      orderBy: { createdAt: 'desc' },
      select: { createdAt: true, user: { select: { displayName: true } }, template: { select: { name: true } } },
    });

    return {
      recipient: { customerId, name: customer.name?.trim() || UNNAMED_CUSTOMER_LABEL, firstName: firstName || 'tudo bem', phone },
      orderId: order?.id ?? null,
      templates: composed,
      lastContact: last
        ? { at: last.createdAt.toISOString(), byDisplayName: last.user.displayName, templateName: last.template?.name ?? null }
        : null,
    };
  }

  private suggest(
    order: { status: string; closedAt: Date | null } | null,
    paidElsewhere: boolean,
    afterEvent: boolean,
  ): TemplateSuggestion | null {
    if (!order) return afterEvent && !paidElsewhere ? 'POST_EVENT' : 'NO_ORDER';
    switch (order.status) {
      case 'OPEN':
        return 'ORDER_OPEN';
      case 'CLOSED':
        return order.closedAt && Date.now() - order.closedAt.getTime() > FORM_REMINDER_AFTER_MS ? 'FORM_REMINDER' : 'ORDER_CLOSED';
      case 'FORM_FILLED':
        return 'FORM_FILLED';
      case 'PAID':
      case 'CONTRACT_SIGNED':
        return 'PAID';
      default:
        return null;
    }
  }

  private variables(
    name: string | null,
    order: OrderRow | null,
    event: { name: string; timezone: string; cashierLocation: string | null },
    user: AuthUser,
  ): TemplateVariables {
    const variables: TemplateVariables = {
      vendedor: user.displayName,
      evento: event.name,
    };
    const first = name?.trim().split(/\s+/)[0];
    if (first) variables.primeiro_nome = first;
    if (event.cashierLocation) variables.local_caixa = event.cashierLocation;
    if (!order) return variables;

    variables.numero_pedido = String(order.number);
    variables.valor = formatBRL(order.totalCents);
    if (order.items.length) {
      variables.produto = [...new Set(order.items.map((i) => i.product.name))].join(', ');
      variables.condicao = order.items
        .map((i) => {
          if (i.condition === 'CASH') return 'à vista';
          const n = i.product.maxInstallments ?? 1;
          return `parcelado em até ${n}x de ${formatBRL(Math.ceil(i.unitPriceCents / n))}`;
        })
        .join('; ');
      const deadlines = order.items.map((i) => i.product.validUntil).filter((d): d is Date => d !== null);
      if (deadlines.length) variables.validade = formatDeadline(new Date(Math.min(...deadlines.map((d) => d.getTime()))), event.timezone);
      const seats = order.items.map((i) => i.product.seats).filter((s): s is number => s !== null);
      if (seats.length) variables.vagas = String(Math.min(...seats));
    }
    if (order.status !== 'OPEN' && order.status !== 'CANCELED' && order.formNonce) {
      variables.link_formulario = this.formToken.urlFor(order.id, order.formNonce);
    }
    return variables;
  }

  /** Cada toque em "Abrir no WhatsApp": registra quem, para quem, qual modelo. */
  async registerContact(input: CreateWhatsappContactRequest, user: AuthUser): Promise<WhatsappContactCreated> {
    const customer = await this.prisma.customer.findUnique({ where: { id: input.customerId }, select: { id: true, phone: true } });
    if (!customer) throw new AppException('NOT_FOUND', 404, 'Participante não encontrado.');
    const phone = customer.phone ? normalizeWhatsapp(customer.phone) : null;
    if (!phone) throw new AppException('VALIDATION_ERROR', 400, 'O participante não tem WhatsApp válido. Corrija o número.');
    if (input.templateId) {
      const template = await this.prisma.messageTemplate.findUnique({ where: { id: input.templateId }, select: { id: true } });
      if (!template) throw new AppException('NOT_FOUND', 404, 'Modelo não encontrado.');
    }
    if (input.orderId) {
      const order = await this.prisma.order.findUnique({ where: { id: input.orderId }, select: { customerId: true, sellerId: true, createdById: true } });
      if (!order || order.customerId !== customer.id) throw new AppException('NOT_FOUND', 404, 'Pedido não encontrado para este participante.');
      if (!(await this.access.canView(user, order))) throw new AppException('FORBIDDEN', 403, 'Você não tem acesso a este pedido.');
    }
    const row = await this.prisma.whatsappContact.create({
      data: { customerId: customer.id, userId: user.id, templateId: input.templateId ?? null, orderId: input.orderId ?? null, phoneUsed: phone },
      select: { id: true, createdAt: true },
    });
    return { id: row.id, createdAt: row.createdAt.toISOString() };
  }
}
