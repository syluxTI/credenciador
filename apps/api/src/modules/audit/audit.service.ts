import { Injectable } from '@nestjs/common';
import type { AuditAction, AuditOutcome, Role } from '@credenciador/shared';
import type { Request } from 'express';
import { getClientInfo, getRequestId } from '../../common/http/client-info.js';
import { Prisma } from '../../generated/prisma/client.js';
import { type DbClient, PrismaService } from '../../infra/prisma/prisma.service.js';
import { sanitizeMetadataObject } from './audit-sanitize.js';

export interface AuditActor {
  userId?: string | null;
  /** Perfis da pessoa no momento (AuthUser.roles). */
  roles?: readonly string[];
  /** Compatibilidade: um perfil só. Prefira `roles`. */
  role?: Role | null;
  /** Nome do ator, ou identificador MASCARADO em tentativas anônimas. */
  label?: string | null;
}

/** Contexto de requisição já extraído (útil fora de controladores, ex.: CLI). */
export interface AuditRequestInfo {
  ip?: string | null;
  userAgent?: string | null;
  requestId?: string | null;
}

export interface AuditRecordInput {
  action: AuditAction;
  outcome: AuditOutcome;
  actor?: AuditActor;
  entityType?: string;
  entityId?: string;
  eventId?: string | null;
  /** Sem segredos: o serviço ainda saneia (remove chaves sensíveis, mascara documentos). */
  metadata?: Record<string, unknown>;
  request?: Request | AuditRequestInfo;
}

function isExpressRequest(value: Request | AuditRequestInfo): value is Request {
  return 'headers' in value && 'method' in value;
}

@Injectable()
export class AuditService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Registra um evento na trilha imutável. Aceita o cliente de uma transação: o registro entra (ou sai)
   * junto com a operação auditada.
   */
  async record(input: AuditRecordInput, tx: DbClient = this.prisma): Promise<void> {
    let ip: string | null = null;
    let userAgent: string | null = null;
    let requestId: string | null = null;
    if (input.request) {
      if (isExpressRequest(input.request)) {
        ({ ip, userAgent } = getClientInfo(input.request));
        requestId = getRequestId(input.request) ?? null;
      } else {
        ip = input.request.ip ?? null;
        userAgent = input.request.userAgent ?? null;
        requestId = input.request.requestId ?? null;
      }
    }
    await tx.auditLog.create({
      data: {
        action: input.action,
        outcome: input.outcome,
        actorUserId: input.actor?.userId ?? null,
        actorRoles: input.actor?.roles ? [...input.actor.roles] : input.actor?.role ? [input.actor.role] : [],
        actorLabel: input.actor?.label?.slice(0, 200) ?? null,
        entityType: input.entityType ?? null,
        entityId: input.entityId ?? null,
        eventId: input.eventId ?? null,
        ip,
        userAgent,
        requestId: requestId?.slice(0, 64) ?? null,
        metadata: sanitizeMetadataObject(input.metadata) as Prisma.InputJsonObject,
      },
    });
  }
}
