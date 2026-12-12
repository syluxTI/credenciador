import { productLogoUrl } from '../files/product-logo-url.js';
import { Injectable } from '@nestjs/common';
import {
  maskDocument,
  normalizeSearchText,
  orderTotalCents,
  ORDER_FORM_INVALID_MESSAGE,
  partnerSurchargeCents,
  type ContractFormAnswers,
  type OrderFormLookupRequest,
  type OrderFormLookupResponse,
  type OrderFormPrefill,
  type OrderFormSubmitRequest,
  type OrderFormSubmitResponse,
} from '@credenciador/shared';
import type { Request } from 'express';
import { AppException } from '../../common/app-exception.js';
import { getClientInfo } from '../../common/http/client-info.js';
import { OrderFormTokenService } from '../../core/order-form-token/order-form-token.service.js';
import { NotificationService } from '../../core/notifications/notification.service.js';
import { displayName } from '../../core/customer-view.js';
import { normalizePhone } from '../../core/phone.js';
import { Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { RateLimitService } from '../../infra/rate-limit/rate-limit.service.js';
import { AuditService } from '../audit/audit.service.js';
import { OrderEventsService } from '../orders/order-events.service.js';
import { formExpiryFrom, lockOrder } from '../orders/order-support.js';
import { lookupCep, lookupCnpj } from './order-form-lookup.js';

const HOUR_SECONDS = 3600;
/**
 * Limites: 300/h por IP (clientes no Wi-Fi do evento compartilham o IP, então o bloqueio é curto) e 20/h por token.
 */
const IP_MAX_PER_HOUR = 300;
const IP_BLOCK_SECONDS = 60;
const TOKEN_MAX_PER_HOUR = 20;
const LOOKUP_MAX_PER_HOUR = 60;

const INVALID = (): AppException => new AppException('ORDER_FORM_INVALID', 410, ORDER_FORM_INVALID_MESSAGE);

/** Formulário público de fechamento (F9): a única tela do cliente. Sem sessão; token no corpo; limite de taxa. */
@Injectable()
export class OrderFormService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tokens: OrderFormTokenService,
    private readonly rateLimit: RateLimitService,
    private readonly effects: OrderEventsService,
    private readonly notifications: NotificationService,
    private readonly audit: AuditService,
  ) {}

  private async limit(tokenHash: string, request: Request, scope: 'form' | 'lookup' = 'form'): Promise<void> {
    const ip = getClientInfo(request).ip ?? 'unknown';
    const rule = (limit: number, blockSeconds: number) => ({ limit, windowSeconds: HOUR_SECONDS, blockSeconds });
    const tokenKey = scope === 'form' ? 'order-form:token' : 'order-form:lookup-token';
    const tokenMax = scope === 'form' ? TOKEN_MAX_PER_HOUR : LOOKUP_MAX_PER_HOUR;
    const [byIp, byToken] = await Promise.all([
      this.rateLimit.consume(this.rateLimit.key('order-form:ip', ip), rule(IP_MAX_PER_HOUR, IP_BLOCK_SECONDS)),
      this.rateLimit.consume(this.rateLimit.key(tokenKey, tokenHash), rule(tokenMax, HOUR_SECONDS)),
    ]);
    if (!byIp.allowed || !byToken.allowed) {
      throw new AppException('RATE_LIMITED', 429, 'Muitas tentativas. Aguarde alguns minutos e tente novamente.', {
        retryAfterSeconds: Math.max(byIp.retryAfterSeconds, byToken.retryAfterSeconds, 1),
      });
    }
  }

  private findByToken(tokenHash: string) {
    return this.prisma.order.findUnique({
      where: { formTokenHash: tokenHash },
      include: {
        event: { select: { name: true } },
        customer: true,
        seller: { select: { id: true, displayName: true } },
        items: { include: { product: { select: { name: true, logoKey: true, logoFileId: true, logoLightFileId: true } } }, orderBy: { createdAt: 'asc' } },
        contractForm: true,
        partner: true,
        payments: { select: { id: true } },
      },
    });
  }

  /**
   * Link válido: pedido fechado e não cancelado, dentro dos 7 dias e, se já pago, ainda sem formulário enviado
   * (pago antes de o formulário estar completo, isto é, enviado e com os dados do sócio quando há sócio: continua valendo até o envio). Mensagem uniforme (não revela o motivo).
   */
  private assertLinkValid(order: {
    status: string;
    closedAt: Date | null;
    formExpiresAt: Date | null;
    formFilledAt: Date | null;
    includesPartner: boolean;
    partner: object | null;
  }): void {
    if (order.status === 'CANCELED' || order.status === 'OPEN') throw INVALID();
    const expiresAt = order.formExpiresAt ?? (order.closedAt ? formExpiryFrom(order.closedAt) : null);
    if (expiresAt && expiresAt.getTime() < Date.now()) throw INVALID();
    const complete = order.formFilledAt !== null && (!order.includesPartner || order.partner !== null);
    if ((order.status === 'PAYMENT_REVIEW' || order.status === 'PAID' || order.status === 'CONTRACT_SIGNED') && complete) throw INVALID();
  }

  async inspect(token: string, request: Request): Promise<OrderFormPrefill> {
    const tokenHash = this.tokens.hashToken(token);
    await this.limit(tokenHash, request);
    const order = await this.findByToken(tokenHash);
    if (!order) throw INVALID();
    this.assertLinkValid(order);
    const answers = (order.contractForm?.answers ?? null) as Partial<ContractFormAnswers> | null;
    const customer = order.customer;
    const customerCpf = customer.documentType === 'CPF' ? customer.document : null;
    const repDoc = answers?.representative?.document ?? customerCpf;
    const addressFromAnswers = answers?.company?.address;
    const address = addressFromAnswers ?? readAddress(customer.address);
    const partner = order.partner;
    return {
      eventName: order.event.name,
      orderNumber: order.number,
      status: order.status,
      sellerDisplayName: order.seller?.displayName ?? null,
      items: order.items.map((item) => ({
        productName: item.product.name,
        logoKey: item.product.logoKey as OrderFormPrefill['items'][number]['logoKey'],
        logoUrl: item.product.logoFileId ? productLogoUrl(item.product.logoFileId) : null,
        logoLightUrl: item.product.logoLightFileId ? productLogoUrl(item.product.logoLightFileId) : null,
        condition: item.condition,
        unitPriceCents: item.unitPriceCents,
      })),
      subtotalCents: order.subtotalCents,
      discountBps: order.discountBps,
      totalWithoutPartnerCents: orderTotalCents(order.subtotalCents, order.discountBps, false, order.includesSecondSeat),
      totalWithPartnerCents: orderTotalCents(order.subtotalCents, order.discountBps, true, order.includesSecondSeat),
      totalCents: order.totalCents,
      includesPartner: order.includesPartner,
      includesSecondSeat: order.includesSecondSeat,
      secondSeatSurchargeCents: order.secondSeatSurchargeCents,
      partnerLocked: isPartnerLocked(order),
      pendingPartnerData: order.includesPartner && order.formFilledAt !== null && order.partner === null,
      prefill: {
        company: {
          document: answers?.company?.document ?? customer.companyDocument,
          legalName: answers?.company?.legalName ?? customer.company,
          address: address ? { ...address, complement: address.complement ?? null } : null,
        },
        representative: {
          fullName: answers?.representative?.fullName ?? customer.name,
          documentMasked: repDoc ? maskDocument(repDoc) : null,
          hasDocumentOnFile: repDoc !== null,
          jobTitle: answers?.representative?.jobTitle ?? customer.jobTitle,
          email: answers?.representative?.email ?? customer.email,
          phone: answers?.representative?.phone ?? customer.phone,
        },
        partner: partner
          ? {
              fullName: partner.fullName,
              documentMasked: maskDocument(partner.document),
              hasDocumentOnFile: true,
              jobTitle: partner.jobTitle,
              email: partner.email,
              phone: partner.phone,
            }
          : null,
      },
      submittedAt: order.contractForm ? order.contractForm.updatedAt.toISOString() : null,
      editable: order.status !== 'CONTRACT_SIGNED',
      expiresAt: (order.formExpiresAt ?? (order.closedAt ? formExpiryFrom(order.closedAt) : null))?.toISOString() ?? null,
    };
  }

  /** Consulta de CEP (ViaCEP) e CNPJ (BrasilAPI) feita pela API; exige token válido; 60/h por token. */
  async lookup(input: OrderFormLookupRequest, request: Request): Promise<OrderFormLookupResponse> {
    const tokenHash = this.tokens.hashToken(input.token);
    await this.limit(tokenHash, request, 'lookup');
    const order = await this.prisma.order.findUnique({
      where: { formTokenHash: tokenHash },
      select: {
        status: true,
        closedAt: true,
        formExpiresAt: true,
        formFilledAt: true,
        includesPartner: true,
        partner: { select: { orderId: true } },
      },
    });
    if (!order) throw INVALID();
    this.assertLinkValid(order);
    if (input.kind === 'CEP') return { kind: 'CEP', address: await lookupCep(input.value.replace(/\D/g, '')) };
    return { kind: 'CNPJ', company: await lookupCnpj(input.value) };
  }

  async submit(input: OrderFormSubmitRequest, request: Request): Promise<OrderFormSubmitResponse> {
    const tokenHash = this.tokens.hashToken(input.token);
    await this.limit(tokenHash, request);
    const found = await this.findByToken(tokenHash);
    if (!found) throw INVALID();
    this.assertLinkValid(found);
    const client = getClientInfo(request);
    // WhatsApp no mesmo formato da base (DDD + número, sem 55): "+55 (61) 9..." e "(61) 9..." são o mesmo número.
    const phoneOf = (value: string): string => normalizePhone(value) ?? value;
    const form: ContractFormAnswers = {
      ...input.answers,
      representative: { ...input.answers.representative, phone: phoneOf(input.answers.representative.phone) },
      partner: input.answers.partner ? { ...input.answers.partner, phone: phoneOf(input.answers.partner.phone) } : null,
    };

    const result = await this.prisma.$transaction(async (tx) => {
      await lockOrder(tx, found.id);
      const order = await tx.order.findUniqueOrThrow({
        where: { id: found.id },
        include: { partner: true, payments: { select: { id: true } }, customer: true },
      });
      this.assertLinkValid(order);
      if (order.status === 'CONTRACT_SIGNED') {
        throw new AppException('ORDER_FORM_CLOSED', 409, 'O contrato já foi assinado. Fale com quem atendeu você para alterar dados.');
      }
      const customer = order.customer;
      const customerCpf = customer.documentType === 'CPF' ? customer.document : null;
      const previous = (await tx.orderContractForm.findUnique({ where: { orderId: found.id } }))?.answers as
        | Partial<ContractFormAnswers>
        | undefined;

      // CPFs: o digitado vale; vazio usa o que já está na base (só quando há).
      const repDocument = form.representative.document ?? previous?.representative?.document ?? customerCpf;
      if (!repDocument) throw fieldError('answers.representative.document', 'Informe o CPF');
      let partnerDocument: string | null = null;
      if (form.includesPartner && form.partner) {
        partnerDocument = form.partner.document ?? order.partner?.document ?? null;
        if (!partnerDocument) throw fieldError('answers.partner.document', 'Informe o CPF do sócio');
        if (partnerDocument === repDocument) {
          throw fieldError('answers.partner.document', 'O CPF do sócio precisa ser diferente do CPF de quem assina');
        }
      }

      const locked = isPartnerLocked(order);
      if (locked && form.includesPartner !== order.includesPartner) {
        throw new AppException(
          'ORDER_INVALID_STATE',
          409,
          'O pedido já tem pagamento registrado; a inclusão do sócio não pode mais mudar.',
        );
      }

      const now = new Date();
      const answers = {
        company: form.company,
        representative: { ...form.representative, document: repDocument },
        includesPartner: form.includesPartner,
        partner: form.includesPartner && form.partner ? { ...form.partner, document: partnerDocument } : null,
        acceptsTerms: true,
      } as unknown as Prisma.InputJsonObject;
      const saved = await tx.orderContractForm.upsert({
        where: { orderId: found.id },
        create: { orderId: found.id, answers, submittedAt: now, ip: client.ip, userAgent: client.userAgent },
        update: { answers, ip: client.ip, userAgent: client.userAgent },
      });

      // Sócio e recálculo do pedido.
      const partnerChanged = form.includesPartner !== order.includesPartner;
      const totalCents = orderTotalCents(order.subtotalCents, order.discountBps, form.includesPartner, order.includesSecondSeat);
      if (form.includesPartner && form.partner && partnerDocument) {
        const linked = await tx.customer.findUnique({ where: { document: partnerDocument }, select: { id: true } });
        const data = {
          fullName: form.partner.fullName,
          document: partnerDocument,
          jobTitle: form.partner.jobTitle,
          email: form.partner.email,
          phone: form.partner.phone,
          customerId: linked?.id ?? null,
        };
        await tx.orderPartner.upsert({ where: { orderId: found.id }, create: { orderId: found.id, ...data }, update: data });
      } else {
        await tx.orderPartner.deleteMany({ where: { orderId: found.id } });
      }
      const firstFill = order.formFilledAt === null;
      await tx.order.update({
        where: { id: found.id },
        data: {
          ...(order.status === 'CLOSED' ? { status: 'FORM_FILLED' } : {}),
          ...(firstFill ? { formFilledAt: now } : {}),
          ...(partnerChanged
            ? {
                includesPartner: form.includesPartner,
                partnerSurchargeCents: form.includesPartner ? partnerSurchargeCents(order.subtotalCents) : 0,
                totalCents,
              }
            : {}),
        },
      });

      // Cadastro do participante.
      const signerIsParticipant = customerCpf !== null && repDocument === customerCpf;
      const changedFields = await this.updateCustomer(tx, customer, form, signerIsParticipant, found.id);

      const actor = { label: 'formulário público' };
      const base = { outcome: 'SUCCESS' as const, actor, eventId: found.eventId, request };
      await this.audit.record(
        {
          ...base,
          action: 'order.form_submitted',
          entityType: 'order',
          entityId: found.id,
          metadata: { orderNumber: found.number, resubmitted: !firstFill, includesPartner: form.includesPartner },
        },
        tx,
      );
      if (partnerChanged) {
        await this.audit.record(
          {
            ...base,
            action: 'order.partner_changed',
            entityType: 'order',
            entityId: found.id,
            metadata: {
              source: 'form',
              before: { includesPartner: order.includesPartner, totalCents: order.totalCents },
              after: { includesPartner: form.includesPartner, totalCents },
            },
          },
          tx,
        );
      }
      await this.audit.record(
        {
          ...base,
          action: 'customer.updated_from_form',
          entityType: 'customer',
          entityId: customer.id,
          metadata: { orderId: found.id, fields: changedFields, signerIsParticipant },
        },
        tx,
      );
      return {
        firstFill,
        partnerChanged,
        submittedAt: saved.updatedAt,
        totalCents,
        includesPartner: form.includesPartner,
        paid: order.status === 'PAYMENT_REVIEW' || order.status === 'PAID',
      };
    });

    await this.effects.changed(found.id);
    if (found.sellerId && (result.firstFill || result.partnerChanged)) {
      const customerName = displayName(found.customer);
      await this.notifications.notify({
        eventId: found.eventId,
        kind: 'FORM_FILLED',
        body: result.firstFill
          ? `${customerName} preencheu o formulário do pedido ${found.number}`
          : `${customerName} ${result.includesPartner ? 'incluiu' : 'retirou'} o sócio no pedido ${found.number}`,
        targetUserIds: [found.sellerId],
        metadata: { orderId: found.id },
        url: `/pedidos/${found.id}`,
      });
    }
    const final = await this.prisma.order.findUniqueOrThrow({
      where: { id: found.id },
      select: { totalCents: true, includesPartner: true },
    });
    return {
      orderNumber: found.number,
      submittedAt: result.submittedAt.toISOString(),
      totalCents: final.totalCents,
      includesPartner: final.includesPartner,
      paid: result.paid,
      paymentOptions: ['CASHIER'],
    };
  }

  /** Empresa/CNPJ/endereço sempre; cargo/e-mail/WhatsApp só quando quem assina é o participante (histórico do anterior). */
  private async updateCustomer(
    tx: Prisma.TransactionClient,
    customer: { id: string; email: string | null; phone: string | null },
    form: ContractFormAnswers,
    signerIsParticipant: boolean,
    orderId: string,
  ): Promise<string[]> {
    const fields = ['company', 'companyDocument', 'address'];
    const rep = form.representative;
    const data: Prisma.CustomerUpdateInput = {
      company: form.company.legalName,
      companySearch: normalizeSearchText(form.company.legalName),
      companyDocument: form.company.document,
      address: { ...form.company.address, complement: form.company.address.complement ?? null },
    };
    if (signerIsParticipant) {
      data.jobTitle = rep.jobTitle;
      fields.push('jobTitle');
      const changes: Prisma.CustomerContactChangeCreateManyInput[] = [];
      if (rep.email.toLowerCase() !== (customer.email ?? '').toLowerCase()) {
        data.email = rep.email;
        fields.push('email');
        if (customer.email) {
          changes.push({ customerId: customer.id, field: 'EMAIL', previousValue: customer.email, newValue: rep.email, source: 'FORM', orderId });
        }
      }
      if (rep.phone !== customer.phone) {
        data.phone = rep.phone;
        data.phoneChangedAt = new Date();
        data.phoneChangedBy = { disconnect: true };
        fields.push('phone');
        if (customer.phone) {
          changes.push({ customerId: customer.id, field: 'PHONE', previousValue: customer.phone, newValue: rep.phone, source: 'FORM', orderId });
        }
      }
      if (changes.length > 0) await tx.customerContactChange.createMany({ data: changes });
    }
    await tx.customer.update({ where: { id: customer.id }, data });
    return fields;
  }
}

/** Pagamento registrado (ou pedido já pago/encerrado): a escolha do sócio fica travada. */
function isPartnerLocked(order: { status: string; payments: readonly unknown[] }): boolean {
  return order.payments.length > 0 || order.status === 'PAID' || order.status === 'CONTRACT_SIGNED';
}

const fieldError = (path: string, message: string): AppException =>
  new AppException('VALIDATION_ERROR', 422, message, { details: [{ path, message }] });

function readAddress(value: unknown): {
  zipCode: string;
  street: string;
  number: string;
  complement: string | null;
  district: string;
  city: string;
  state: string;
} | null {
  if (!value || typeof value !== 'object') return null;
  const v = value as Record<string, unknown>;
  const str = (key: string): string | null => (typeof v[key] === 'string' ? v[key] : null);
  const zipCode = str('zipCode');
  const street = str('street');
  const number = str('number');
  const district = str('district');
  const city = str('city');
  const state = str('state');
  if (!zipCode || !street || !number || !district || !city || !state) return null;
  return { zipCode, street, number, complement: str('complement'), district, city, state };
}
