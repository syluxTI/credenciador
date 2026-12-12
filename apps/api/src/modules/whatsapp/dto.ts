import {
  accessMessageSchema,
  accessMessagesOverviewSchema,
  bulkAccessMessagesRequestSchema,
  bulkAccessMessagesResponseSchema,
  cancelAccessMessagesResponseSchema,
  idSchema,
  saveWhatsappConnectionRequestSchema,
  whatsappConnectionSchema,
} from '@credenciador/shared';
import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

export class WhatsappConnectionDto extends createZodDto(whatsappConnectionSchema) {}
export class SaveWhatsappConnectionRequestDto extends createZodDto(saveWhatsappConnectionRequestSchema) {}
export class AccessMessagesOverviewDto extends createZodDto(accessMessagesOverviewSchema) {}
export class BulkAccessMessagesRequestDto extends createZodDto(bulkAccessMessagesRequestSchema) {}
export class BulkAccessMessagesResponseDto extends createZodDto(bulkAccessMessagesResponseSchema) {}
export class CancelAccessMessagesResponseDto extends createZodDto(cancelAccessMessagesResponseSchema) {}
export class AccessMessageDto extends createZodDto(accessMessageSchema) {}
export class UserIdParamDto extends createZodDto(z.object({ id: idSchema })) {}
