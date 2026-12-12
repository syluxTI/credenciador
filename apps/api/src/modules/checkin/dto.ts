import {
  checkinCorrectionRequestSchema,
  checkinCorrectionResponseSchema,
  checkinIncidentListResponseSchema,
  checkinIncidentSchema,
  checkinSummarySchema,
  createCheckinIncidentRequestSchema,
  listCheckinIncidentsQuerySchema,
} from '@credenciador/shared';
import { createZodDto } from 'nestjs-zod';

export class CheckinSummaryDto extends createZodDto(checkinSummarySchema) {}
export class CheckinIncidentDto extends createZodDto(checkinIncidentSchema) {}
export class CreateCheckinIncidentDto extends createZodDto(createCheckinIncidentRequestSchema) {}
export class ListCheckinIncidentsQueryDto extends createZodDto(listCheckinIncidentsQuerySchema) {}
export class CheckinIncidentListResponseDto extends createZodDto(checkinIncidentListResponseSchema) {}
export class CheckinCorrectionDto extends createZodDto(checkinCorrectionRequestSchema) {}
export class CheckinCorrectionResponseDto extends createZodDto(checkinCorrectionResponseSchema) {}
