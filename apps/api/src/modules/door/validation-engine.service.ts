import { createHmac } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import {
  INVALID_REASON_MESSAGES,
  looksLikeNativeQr,
  ticketTierFromCategory,
  parseNativeQr,
  parseShortCode,
  ROLE_GROUPS,
  type InvalidReason,
  type ValidateTicketRequest,
  type ValidateTicketResponse,
  type ValidatedTicket,
  type ValidationMethod,
} from '@credenciador/shared';
import type { Request } from 'express';
import type { AuthUser } from '../../common/auth/auth.types.js';
import { AppException } from '../../common/app-exception.js';
import { AppConfig } from '../../config/app-config.js';
import { getClientInfo } from '../../common/http/client-info.js';
import { documentMasked, ticketHolderName } from '../../core/customer-view.js';
import { TicketTokenService } from '../../core/ticket-token.service.js';
import { Prisma } from '../../generated/prisma/client.js';
import type { Event, TicketValidation } from '../../generated/prisma/client.js';
import { PrismaService, type TxClient } from '../../infra/prisma/prisma.service.js';
import { RateLimitService } from '../../infra/rate-limit/rate-limit.service.js';
import { RealtimeService } from '../../core/realtime/realtime.service.js';
import { AuditService } from '../audit/audit.service.js';
import { EventsService, eventToday } from '../events/events.service.js';
import { candidateVariants, extractQrCandidates } from './external-qr.js';

/** Limites por usuário (docs/04 §8.5): QR/código 120/min e MANUAL 30/min, em baldes separados. */
const VALIDATE_RATE = { limit: 120, windowSeconds: 60, blockSeconds: 0 } as const;
const MANUAL_RATE = { limit: 30, windowSeconds: 60, blockSeconds: 0 } as const;

/** Ingresso com o que o motor precisa para decidir e para montar a resposta. */
const ticketInclude = {
  customer: { select: { id: true, name: true, document: true, documentType: true, company: true } },
  category: { select: { name: true } },
  event: { select: { name: true } },
} satisfies Prisma.TicketInclude;
type TicketRow = Prisma.TicketGetPayload<{ include: typeof ticketInclude }>;

interface Resolved {
  ticket: TicketRow | null;
  method: ValidationMethod;
  /** Hash da credencial apresentada (para detectar reemissão entre a busca e a trava). */
  presented: { token?: string; code?: string };
  invalid?: InvalidReason;
}

interface LockedRow {
  id: string;
  status: 'PENDING' | 'VALIDATED' | 'REVOKED';
  token_hash: string | null;
  short_code_hash: string | null;
}

/** Violação de unicidade (P2002): idempotência ou "um aprovado por ingresso". */
function isUniqueViolation(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
}

/** lock_timeout do PostgreSQL (55P03) chega embrulhado pelo adaptador; detecta pelo texto/código. */
function isLockTimeout(error: unknown): boolean {
  const text = error instanceof Error ? `${error.message} ${JSON.stringify((error as { meta?: unknown }).meta ?? '')}` : '';
  return text.includes('55P03') || text.includes('lock timeout');
}

/**
 * Motor de validação de ingressos (docs/04 §6 e §8.5). Peça mais crítica do produto: a decisão acontece
 * SEMPRE no servidor, e a unicidade da validação é garantida por trava de linha + UPDATE condicional +
 * índice único parcial.
 */
@Injectable()
export class ValidationEngine {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tokens: TicketTokenService,
    private readonly audit: AuditService,
    private readonly events: EventsService,
    private readonly rateLimit: RateLimitService,
    private readonly realtime: RealtimeService,
    private readonly config: AppConfig,
  ) {}

  async validate(input: ValidateTicketRequest, user: AuthUser, request: Request): Promise<ValidateTicketResponse> {
    await this.enforceRateLimit(user, input.method === 'MANUAL');
    const event = await this.events.resolve(input.eventId);
    if (event.status !== 'ACTIVE') {
      throw new AppException('EVENT_NOT_ACTIVE', 409, 'Este evento não está aberto para credenciamento.');
    }
    const resolved = await this.resolve(input, event);
    if (!resolved.ticket) {
      return this.recordInvalid(resolved, event, user, request, resolved.invalid ?? 'NOT_FOUND', input);
    }
    if (resolved.ticket.eventId !== event.id) {
      return this.recordInvalid(resolved, event, user, request, 'WRONG_EVENT');
    }
    // Duas tentativas idênticas simultâneas: uma pode perder a corrida do índice único; reler resolve.
    for (let attempt = 0; ; attempt += 1) {
      try {
        return await this.decide(input, resolved, resolved.ticket, event, user, request);
      } catch (error) {
        if (isUniqueViolation(error) && attempt < 2) continue;
        if (isLockTimeout(error)) {
          throw new AppException('CONFLICT', 409, 'O sistema está ocupado com este ingresso. Tente novamente.');
        }
        throw error;
      }
    }
  }

  /** HMAC do conteúdo lido (domínio separado dos demais hashes): conta repetições sem guardar o QR. */
  private payloadHash(payload: string): string {
    return createHmac('sha256', this.config.env.QR_TOKEN_SECRET)
      .update('invalid-qr:v1:')
      .update(payload.trim())
      .digest('hex');
  }

  private async enforceRateLimit(user: AuthUser, manual: boolean): Promise<void> {
    const result = manual
      ? await this.rateLimit.consume(this.rateLimit.key('door:manual', user.id), MANUAL_RATE)
      : await this.rateLimit.consume(this.rateLimit.key('door:validate', user.id), VALIDATE_RATE);
    if (!result.allowed) {
      throw new AppException('RATE_LIMITED', 429, 'Muitas leituras em pouco tempo. Aguarde um instante.', {
        retryAfterSeconds: Math.max(1, result.retryAfterSeconds),
      });
    }
  }

  /** Localiza o ingresso sem travar nada. O conteúdo lido só serve para isso (nunca é gravado). */
  private async resolve(input: ValidateTicketRequest, event: Event): Promise<Resolved> {
    if (input.method === 'QR') {
      const payload = input.payload.trim();
      if (looksLikeNativeQr(payload)) {
        const token = parseNativeQr(payload);
        if (!token) return { ticket: null, method: 'QR_NATIVE', presented: {}, invalid: 'MALFORMED' };
        const hash = this.tokens.hashToken(token);
        const ticket = await this.prisma.ticket.findUnique({ where: { tokenHash: hash }, include: ticketInclude });
        return { ticket, method: 'QR_NATIVE', presented: { token: hash }, invalid: 'NOT_FOUND' };
      }
      // QR externo: candidatos extraídos do texto, cada um com correspondência EXATA com o código importado do evento.
      // O primeiro candidato que casa com UM único ingresso vence; zero ou vários → não reconhecido.
      const candidates = extractQrCandidates(payload);
      if (candidates.length === 0) return { ticket: null, method: 'QR_EXTERNAL', presented: {}, invalid: 'UNRECOGNIZED' };
      const values = [...new Set(candidates.flatMap(candidateVariants))];
      const found = await this.prisma.ticket.findMany({
        where: { eventId: event.id, OR: [{ externalTicketId: { in: values } }, { externalQrId: { in: values } }] },
        select: { id: true, externalTicketId: true, externalQrId: true },
        take: 200,
      });
      for (const candidate of candidates) {
        const forms = new Set(candidateVariants(candidate));
        const matches = found.filter(
          (t) => (t.externalTicketId !== null && forms.has(t.externalTicketId)) || (t.externalQrId !== null && forms.has(t.externalQrId)),
        );
        if (matches.length === 1) {
          const ticket = await this.prisma.ticket.findUnique({ where: { id: (matches[0] as { id: string }).id }, include: ticketInclude });
          return { ticket, method: 'QR_EXTERNAL', presented: {}, invalid: 'UNRECOGNIZED' };
        }
        if (matches.length > 1) break; // ambíguo: não adivinha (mesmo resultado de não encontrado)
      }
      return { ticket: null, method: 'QR_EXTERNAL', presented: {}, invalid: 'UNRECOGNIZED' };
    }
    if (input.method === 'CODE') {
      const code = parseShortCode(input.code);
      if (!code) return { ticket: null, method: 'SHORT_CODE', presented: {}, invalid: 'NOT_FOUND' };
      const hash = this.tokens.hashShortCode(code);
      const ticket = await this.prisma.ticket.findUnique({ where: { shortCodeHash: hash }, include: ticketInclude });
      return { ticket, method: 'SHORT_CODE', presented: { code: hash }, invalid: 'NOT_FOUND' };
    }
    const ticket = await this.prisma.ticket.findUnique({ where: { id: input.ticketId }, include: ticketInclude });
    return { ticket, method: 'MANUAL_SEARCH', presented: {}, invalid: 'NOT_FOUND' };
  }

  /** Auditoria de leitura sem ingresso (sem gravar o conteúdo lido). */
  private async recordInvalid(
    resolved: Resolved,
    event: Event,
    user: AuthUser,
    request: Request,
    reason: InvalidReason,
    input?: ValidateTicketRequest,
  ): Promise<ValidateTicketResponse> {
    // Ocorrência INVALID_QR: só o HMAC do conteúdo lido (nunca o conteúdo) permite contar repetições.
    if (input?.method === 'QR') {
      await this.prisma.checkinIncident.create({
        data: {
          eventId: event.id,
          eventDay: new Date(`${eventToday(event).date}T00:00:00.000Z`),
          kind: 'INVALID_QR',
          reportedById: user.id,
          payloadHash: this.payloadHash(input.payload),
          entryPoint: input.entryPoint ?? null,
        },
      });
    }
    await this.audit.record({
      action: 'ticket.validation.invalid',
      outcome: 'FAILURE',
      actor: { userId: user.id, roles: user.roles, label: user.name },
      eventId: event.id,
      metadata: { reason, method: resolved.method },
      request,
    });
    return { outcome: 'INVALID', reason, message: INVALID_REASON_MESSAGES[reason], ticket: null };
  }

  private async decide(
    input: ValidateTicketRequest,
    resolved: Resolved,
    found: TicketRow,
    event: Event,
    user: AuthUser,
    request: Request,
  ): Promise<ValidateTicketResponse> {
    const client = getClientInfo(request);
    const actor = { userId: user.id, roles: user.roles, label: user.name } as const;
    const dayText = eventToday(event).date;
    const eventDay = new Date(`${dayText}T00:00:00.000Z`);

    let newPresent: number | null = null;
    let newAt = new Date();
    const result = await this.prisma.$transaction(
      async (tx): Promise<ValidateTicketResponse> => {
        await tx.$executeRaw`SET LOCAL lock_timeout = '3s'`;
        const locked = await tx.$queryRaw<LockedRow[]>`
          SELECT id::text AS id, status::text AS status, token_hash, short_code_hash
          FROM tickets WHERE id = ${found.id}::uuid FOR NO KEY UPDATE`;
        const row = locked[0];
        if (!row) {
          return { outcome: 'INVALID', reason: 'NOT_FOUND', message: INVALID_REASON_MESSAGES.NOT_FOUND, ticket: null };
        }

        // Idempotência: mesma leitura reenviada devolve o resultado gravado.
        const previous = await tx.ticketValidation.findFirst({
          where: { validatedById: user.id, requestId: input.requestId },
        });
        if (previous) {
          if (previous.ticketId !== found.id) {
            throw new AppException(
              'REQUEST_ID_REUSED',
              409,
              'Esta leitura já foi usada para outro ingresso. Leia o código novamente.',
            );
          }
          return this.replay(tx, previous, user);
        }

        // Credencial reemitida entre a busca e a trava: o código lido não vale mais.
        const stale =
          (resolved.presented.token !== undefined && row.token_hash !== resolved.presented.token) ||
          (resolved.presented.code !== undefined && row.short_code_hash !== resolved.presented.code);
        if (stale) {
          return { outcome: 'INVALID', reason: 'NOT_FOUND', message: INVALID_REASON_MESSAGES.NOT_FOUND, ticket: null };
        }

        const record = async (
          outcome: 'APPROVED' | 'DUPLICATE' | 'REVOKED',
          createdAt?: Date,
        ): Promise<TicketValidation> =>
          tx.ticketValidation.create({
            data: {
              ticketId: found.id,
              eventId: event.id,
              // Check-in por dia: o dia do evento no fuso do evento (um APPROVED por ingresso e dia).
              eventDay,
              validatedById: user.id,
              outcome,
              method: resolved.method,
              requestId: input.requestId,
              entryPoint: input.entryPoint ?? null,
              device: input.device ?? null,
              ip: client.ip,
              userAgent: client.userAgent,
              ...(createdAt ? { createdAt } : {}),
            },
          });
        const auditMeta = { method: resolved.method, ticketId: found.id };

        if (row.status === 'REVOKED') {
          await record('REVOKED');
          await this.audit.record(
            {
              action: 'ticket.validation.rejected',
              outcome: 'FAILURE',
              actor,
              entityType: 'ticket',
              entityId: found.id,
              eventId: event.id,
              metadata: auditMeta,
              request,
            },
            tx,
          );
          return {
            outcome: 'INVALID',
            reason: 'NOT_AUTHORIZED',
            message: INVALID_REASON_MESSAGES.NOT_AUTHORIZED,
            ticket: this.view(found, 'REVOKED'),
          };
        }

        // Check-in POR DIA: já existe aprovação deste ingresso hoje? Então é repetição (não há segundo no dia).
        const today = await tx.ticketValidation.findFirst({
          where: { ticketId: found.id, eventDay, outcome: 'APPROVED' },
        });
        if (today) {
          await record('DUPLICATE');
          await tx.checkinIncident.create({
            data: {
              eventId: event.id,
              eventDay,
              kind: 'ALREADY_USED_TODAY',
              ticketId: found.id,
              customerId: found.customer.id,
              reportedById: user.id,
              entryPoint: input.entryPoint ?? null,
            },
          });
          await this.audit.record(
            {
              action: 'ticket.validation.duplicate',
              outcome: 'FAILURE',
              actor,
              entityType: 'ticket',
              entityId: found.id,
              eventId: event.id,
              metadata: auditMeta,
              request,
            },
            tx,
          );
          return this.alreadyUsed(tx, found, user, today);
        }

        // PENDING (primeiro dia) ou VALIDATED em dia anterior. QR externo exige conferência do documento.
        if (
          resolved.method === 'QR_EXTERNAL' &&
          event.externalQrRequiresConfirmation &&
          !(input.method === 'QR' && input.confirm === true)
        ) {
          return {
            outcome: 'NEEDS_CONFIRMATION',
            ticket: this.view(found, row.status === 'VALIDATED' ? 'VALIDATED' : 'PENDING'),
            source: 'EXTERNAL_QR',
          };
        }

        // O índice único parcial (ticket, dia) é a barreira final; a trava de linha já serializa os concorrentes.
        const approved = await record('APPROVED');
        await tx.$executeRaw`
          UPDATE tickets SET status = 'VALIDATED', validated_at = COALESCE(validated_at, ${approved.createdAt}),
            updated_at = now()
          WHERE id = ${found.id}::uuid AND status IN ('PENDING', 'VALIDATED')`;
        await this.audit.record(
          {
            action: 'ticket.validation.approved',
            outcome: 'SUCCESS',
            actor,
            entityType: 'ticket',
            entityId: found.id,
            eventId: event.id,
            metadata: { ...auditMeta, eventDay: dayText },
            request,
          },
          tx,
        );
        newPresent = await tx.ticketValidation.count({
          where: { eventId: event.id, eventDay, outcome: 'APPROVED' },
        });
        newAt = approved.createdAt;
        return {
          outcome: 'VALID',
          ticket: this.view(found, 'VALIDATED'),
          eventDay: dayText,
          validatedAt: approved.createdAt.toISOString(),
          validatedByName: user.name,
          method: resolved.method,
          replayed: false,
        };
      },
      { maxWait: 10_000, timeout: 20_000 },
    );
    // Depois do commit: avisa a lista de ativos e o placar (SSE `checkin:novo`).
    if (newPresent !== null && result.outcome === 'VALID') {
      this.realtime.publish(
        'checkin:novo',
        {
          eventDay: dayText,
          ticketId: found.id,
          customerId: found.customer.id,
          name: ticketHolderName(found),
          category: found.category?.name ?? null,
          tier: ticketTierFromCategory(found.category?.name),
          at: newAt.toISOString(),
          presentToday: newPresent,
        },
        { roles: [...ROLE_GROUPS.CLIENT_DESK, ...ROLE_GROUPS.CHECKIN] },
      );
    }
    return result;
  }

  /** Reconstrói a resposta de uma tentativa já gravada (mesmo requestId). */
  private async replay(tx: TxClient, previous: TicketValidation, user: AuthUser): Promise<ValidateTicketResponse> {
    const ticket = await tx.ticket.findUniqueOrThrow({ where: { id: previous.ticketId }, include: ticketInclude });
    if (previous.outcome === 'APPROVED') {
      return {
        outcome: 'VALID',
        ticket: this.view(ticket, 'VALIDATED'),
        eventDay: previous.eventDay.toISOString().slice(0, 10),
        validatedAt: previous.createdAt.toISOString(),
        validatedByName: user.name,
        method: previous.method,
        replayed: true,
      };
    }
    if (previous.outcome === 'REVOKED') {
      return {
        outcome: 'INVALID',
        reason: 'NOT_AUTHORIZED',
        message: INVALID_REASON_MESSAGES.NOT_AUTHORIZED,
        ticket: this.view(ticket, ticket.status),
      };
    }
    const dayApproval = await tx.ticketValidation.findFirst({
      where: { ticketId: ticket.id, eventDay: previous.eventDay, outcome: 'APPROVED' },
    });
    return this.alreadyUsed(tx, ticket, user, dayApproval ?? undefined);
  }

  /** "Já fez check-in hoje": mostra a aprovação do dia (do `day` dado, ou do dia da tentativa repetida). */
  private async alreadyUsed(
    tx: TxClient,
    ticket: TicketRow,
    user: AuthUser,
    known?: TicketValidation,
  ): Promise<ValidateTicketResponse> {
    const first =
      known ??
      (await tx.ticketValidation.findFirst({
        where: { ticketId: ticket.id, outcome: 'APPROVED' },
        orderBy: { createdAt: 'desc' },
      }));
    const byId = first?.validatedById;
    const by = byId ? await tx.user.findUnique({ where: { id: byId }, select: { name: true } }) : null;
    const firstAt = first?.createdAt ?? ticket.validatedAt ?? new Date();
    return {
      outcome: 'ALREADY_USED',
      ticket: this.view(ticket, 'VALIDATED'),
      eventDay: (first?.eventDay ?? new Date()).toISOString().slice(0, 10),
      firstValidatedAt: firstAt.toISOString(),
      firstValidatedByName: by?.name ?? 'Não registrado',
      firstValidationMethod: first?.method ?? 'MANUAL_SEARCH',
      validatedByYou: first?.validatedById === user.id,
      secondsSinceFirstValidation: Math.max(0, Math.floor((Date.now() - firstAt.getTime()) / 1000)),
    };
  }

  /** Dados mostrados ao operador — sempre vindos do banco, com documento mascarado. */
  private view(ticket: TicketRow, status: ValidatedTicket['status']): ValidatedTicket {
    return {
      id: ticket.id,
      customerId: ticket.customer.id,
      holderName: ticketHolderName(ticket),
      documentMasked: documentMasked(ticket.customer),
      documentType: ticket.customer.documentType,
      category: ticket.category?.name ?? null,
      tier: ticketTierFromCategory(ticket.category?.name),
      origin: ticket.origin,
      company: ticket.customer.company,
      status,
      source: ticket.source,
      eventName: ticket.event.name,
    };
  }
}
