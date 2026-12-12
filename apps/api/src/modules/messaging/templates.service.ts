import { Injectable } from '@nestjs/common';
import { hasAnyRole, type CreateMessageTemplateRequest, type MessageTemplate, type UpdateMessageTemplateRequest } from '@credenciador/shared';
import type { Request } from 'express';
import { AppException } from '../../common/app-exception.js';
import type { AuthUser } from '../../common/auth/auth.types.js';
import type { MessageTemplate as TemplateRow } from '../../generated/prisma/client.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';

export function toTemplate(row: TemplateRow): MessageTemplate {
  return {
    id: row.id,
    name: row.name,
    body: row.body,
    suggestion: row.suggestion,
    isLocked: row.isLocked,
    isActive: row.isActive,
    sortOrder: row.sortOrder,
    updatedAt: row.updatedAt.toISOString(),
  };
}

function isUniqueViolation(error: unknown): boolean {
  return typeof error === 'object' && error !== null && (error as { code?: string }).code === 'P2002';
}

@Injectable()
export class TemplatesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  /** Só o ADMIN enxerga os inativos. */
  async list(user: AuthUser, includeInactive: boolean): Promise<MessageTemplate[]> {
    const withInactive = includeInactive && hasAnyRole(user.roles, ['ADMIN']);
    const rows = await this.prisma.messageTemplate.findMany({
      where: withInactive ? {} : { isActive: true },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
    });
    return rows.map(toTemplate);
  }

  async create(input: CreateMessageTemplateRequest, user: AuthUser, request: Request): Promise<MessageTemplate> {
    try {
      return await this.prisma.$transaction(async (tx) => {
        const row = await tx.messageTemplate.create({
          data: {
            name: input.name,
            body: input.body,
            suggestion: input.suggestion ?? null,
            isLocked: input.isLocked,
            isActive: input.isActive,
            sortOrder: input.sortOrder,
            updatedById: user.id,
          },
        });
        await this.audit.record(
          {
            action: 'template.created',
            outcome: 'SUCCESS',
            actor: { userId: user.id, roles: user.roles, label: user.name },
            entityType: 'message_template',
            entityId: row.id,
            metadata: { name: row.name, suggestion: row.suggestion, isLocked: row.isLocked },
            request,
          },
          tx,
        );
        return toTemplate(row);
      });
    } catch (error) {
      if (isUniqueViolation(error)) throw new AppException('CONFLICT', 409, 'Já existe um modelo com esse nome.');
      throw error;
    }
  }

  async update(id: string, input: UpdateMessageTemplateRequest, user: AuthUser, request: Request): Promise<MessageTemplate> {
    const current = await this.prisma.messageTemplate.findUnique({ where: { id } });
    if (!current) throw new AppException('NOT_FOUND', 404, 'Modelo não encontrado.');
    try {
      return await this.prisma.$transaction(async (tx) => {
        const row = await tx.messageTemplate.update({
          where: { id },
          data: {
            ...(input.name !== undefined ? { name: input.name } : {}),
            ...(input.body !== undefined ? { body: input.body } : {}),
            ...(input.suggestion !== undefined ? { suggestion: input.suggestion } : {}),
            ...(input.isLocked !== undefined ? { isLocked: input.isLocked } : {}),
            ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
            ...(input.sortOrder !== undefined ? { sortOrder: input.sortOrder } : {}),
            updatedById: user.id,
          },
        });
        await this.audit.record(
          {
            action: 'template.updated',
            outcome: 'SUCCESS',
            actor: { userId: user.id, roles: user.roles, label: user.name },
            entityType: 'message_template',
            entityId: id,
            metadata: { fields: Object.keys(input).filter((k) => input[k as keyof UpdateMessageTemplateRequest] !== undefined), bodyChanged: input.body !== undefined && input.body !== current.body },
            request,
          },
          tx,
        );
        return toTemplate(row);
      });
    } catch (error) {
      if (isUniqueViolation(error)) throw new AppException('CONFLICT', 409, 'Já existe um modelo com esse nome.');
      throw error;
    }
  }
}
