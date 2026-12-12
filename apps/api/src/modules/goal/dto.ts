import {
  createMilestoneRequestSchema,
  goalStatusSchema,
  idSchema,
  milestoneSchema,
  updateMilestoneRequestSchema,
} from '@credenciador/shared';
import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

export class GoalStatusDto extends createZodDto(goalStatusSchema) {}
export class MilestoneDto extends createZodDto(milestoneSchema) {}
export class CreateMilestoneRequestDto extends createZodDto(createMilestoneRequestSchema) {}
export class UpdateMilestoneRequestDto extends createZodDto(updateMilestoneRequestSchema) {}
export class MilestoneIdParamDto extends createZodDto(z.object({ id: idSchema })) {}
