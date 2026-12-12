import {
  askAssistantRequestSchema,
  askAssistantResponseSchema,
  assistantKnowledgeSchema,
  assistantStateSchema,
  updateAssistantKnowledgeRequestSchema,
} from '@credenciador/shared';
import { createZodDto } from 'nestjs-zod';

export class AssistantStateDto extends createZodDto(assistantStateSchema) {}
export class AskAssistantRequestDto extends createZodDto(askAssistantRequestSchema) {}
export class AskAssistantResponseDto extends createZodDto(askAssistantResponseSchema) {}
export class AssistantKnowledgeDto extends createZodDto(assistantKnowledgeSchema) {}
export class UpdateAssistantKnowledgeRequestDto extends createZodDto(updateAssistantKnowledgeRequestSchema) {}
