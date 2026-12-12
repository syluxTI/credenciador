import {
  createMessageTemplateRequestSchema,
  createWhatsappContactRequestSchema,
  idSchema,
  messageTemplateListResponseSchema,
  messageTemplateSchema,
  updateMessageTemplateRequestSchema,
  whatsappComposeQuerySchema,
  whatsappComposeSchema,
  whatsappContactCreatedSchema,
} from '@credenciador/shared';
import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

export class MessageTemplateDto extends createZodDto(messageTemplateSchema) {}
export class MessageTemplateListResponseDto extends createZodDto(messageTemplateListResponseSchema) {}
export class CreateMessageTemplateDto extends createZodDto(createMessageTemplateRequestSchema) {}
export class UpdateMessageTemplateDto extends createZodDto(updateMessageTemplateRequestSchema) {}
export class TemplateIdParamDto extends createZodDto(z.object({ id: idSchema })) {}
export class TemplateListQueryDto extends createZodDto(
  z.object({ includeInactive: z.enum(['true', 'false']).optional() }),
) {}
export class WhatsappComposeQueryDto extends createZodDto(whatsappComposeQuerySchema) {}
export class WhatsappComposeDto extends createZodDto(whatsappComposeSchema) {}
export class CreateWhatsappContactDto extends createZodDto(createWhatsappContactRequestSchema) {}
export class WhatsappContactCreatedDto extends createZodDto(whatsappContactCreatedSchema) {}
export class CustomerIdParamDto extends createZodDto(z.object({ customerId: idSchema })) {}
