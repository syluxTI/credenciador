import {
  idSchema,
  listTicketsQuerySchema,
  revokeTicketRequestSchema,
  ticketDetailSchema,
  ticketListResponseSchema,
} from '@credenciador/shared';
import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

export class ListTicketsQueryDto extends createZodDto(listTicketsQuerySchema) {}
export class TicketListResponseDto extends createZodDto(ticketListResponseSchema) {}
export class TicketDetailDto extends createZodDto(ticketDetailSchema) {}
export class RevokeTicketRequestDto extends createZodDto(revokeTicketRequestSchema) {}
export class TicketIdParamDto extends createZodDto(z.object({ id: idSchema })) {}
