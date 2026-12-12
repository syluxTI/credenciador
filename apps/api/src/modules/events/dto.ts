import {
  eventResetBaselineRequestSchema,
  eventResetBaselineSchema,
  eventResetPreviewSchema,
  eventResetRequestSchema,
  eventResetResultSchema,
  eventListResponseSchema,
  eventSchema,
  idSchema,
  publicConfigSchema,
  ticketCategoryListResponseSchema,
  updateEventRequestSchema,
} from '@credenciador/shared';
import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

export class PublicConfigDto extends createZodDto(publicConfigSchema) {}
export class EventDto extends createZodDto(eventSchema) {}
export class EventListResponseDto extends createZodDto(eventListResponseSchema) {}
export class UpdateEventRequestDto extends createZodDto(updateEventRequestSchema) {}
export class TicketCategoryListResponseDto extends createZodDto(ticketCategoryListResponseSchema) {}
export class EventIdParamDto extends createZodDto(z.object({ id: idSchema })) {}
export class EventResetPreviewDto extends createZodDto(eventResetPreviewSchema) {}
export class EventResetRequestDto extends createZodDto(eventResetRequestSchema) {}
export class EventResetResultDto extends createZodDto(eventResetResultSchema) {}
export class EventResetBaselineRequestDto extends createZodDto(eventResetBaselineRequestSchema) {}
export class EventResetBaselineDto extends createZodDto(eventResetBaselineSchema) {}
