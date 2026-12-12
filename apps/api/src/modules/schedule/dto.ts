import {
  createScheduleItemRequestSchema,
  idSchema,
  scheduleItemSchema,
  scheduleResponseSchema,
  updateScheduleItemRequestSchema,
} from '@credenciador/shared';
import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

export class ScheduleResponseDto extends createZodDto(scheduleResponseSchema) {}
export class ScheduleItemDto extends createZodDto(scheduleItemSchema) {}
export class CreateScheduleItemRequestDto extends createZodDto(createScheduleItemRequestSchema) {}
export class UpdateScheduleItemRequestDto extends createZodDto(updateScheduleItemRequestSchema) {}
export class ScheduleItemIdParamDto extends createZodDto(z.object({ id: idSchema })) {}
