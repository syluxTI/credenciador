import { auditLogListResponseSchema, listAuditLogsQuerySchema } from '@credenciador/shared';
import { createZodDto } from 'nestjs-zod';

export class ListAuditLogsQueryDto extends createZodDto(listAuditLogsQuerySchema) {}
export class AuditLogListResponseDto extends createZodDto(auditLogListResponseSchema) {}
