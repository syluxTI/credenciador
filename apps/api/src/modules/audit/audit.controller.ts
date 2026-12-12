import { Controller, Get, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { type AuditLogListResponse, buildPaginated } from '@credenciador/shared';
import { ZodResponse } from 'nestjs-zod';
import { Roles } from '../../common/decorators/index.js';
import { Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { AuditLogListResponseDto, ListAuditLogsQueryDto } from './dto.js';

@ApiTags('audit')
@Controller('audit-logs')
export class AuditController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  @Roles('ADMIN')
  @ZodResponse({
    status: 200,
    type: AuditLogListResponseDto,
    description: 'Trilha de auditoria (somente leitura)',
  })
  async list(@Query() query: ListAuditLogsQueryDto): Promise<AuditLogListResponse> {
    const where: Prisma.AuditLogWhereInput = {
      ...(query.action ? { action: { startsWith: query.action } } : {}),
      ...(query.outcome ? { outcome: query.outcome } : {}),
      ...(query.actorUserId ? { actorUserId: query.actorUserId } : {}),
      ...(query.entityType ? { entityType: query.entityType } : {}),
      ...(query.entityId ? { entityId: query.entityId } : {}),
      ...(query.from || query.to
        ? {
            occurredAt: {
              ...(query.from ? { gte: new Date(query.from) } : {}),
              ...(query.to ? { lte: new Date(query.to) } : {}),
            },
          }
        : {}),
    };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.auditLog.findMany({
        where,
        orderBy: [{ occurredAt: 'desc' }, { id: 'desc' }],
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
      this.prisma.auditLog.count({ where }),
    ]);
    const items = rows.map((row) => ({
      id: row.id,
      occurredAt: row.occurredAt.toISOString(),
      action: row.action,
      outcome: row.outcome,
      actor: { userId: row.actorUserId, roles: row.actorRoles, label: row.actorLabel },
      entityType: row.entityType,
      entityId: row.entityId,
      ip: row.ip,
      userAgent: row.userAgent,
      requestId: row.requestId,
      metadata: (row.metadata ?? {}) as Record<string, unknown>,
    }));
    return buildPaginated(items, total, query.page, query.pageSize);
  }
}
