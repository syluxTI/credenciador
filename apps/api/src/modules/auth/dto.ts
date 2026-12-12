import {
  inviteAcceptRequestSchema,
  inviteInspectRequestSchema,
  invitePreviewSchema,
  loginRequestSchema,
  sessionResponseSchema,
} from '@credenciador/shared';
import { createZodDto } from 'nestjs-zod';

export class LoginRequestDto extends createZodDto(loginRequestSchema) {}
export class SessionResponseDto extends createZodDto(sessionResponseSchema) {}
export class InviteInspectRequestDto extends createZodDto(inviteInspectRequestSchema) {}
export class InvitePreviewDto extends createZodDto(invitePreviewSchema) {}
export class InviteAcceptRequestDto extends createZodDto(inviteAcceptRequestSchema) {}
