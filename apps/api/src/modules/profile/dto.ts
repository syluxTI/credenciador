import {
  changePasswordRequestSchema,
  idSchema,
  profileSchema,
  revokeOtherSessionsResponseSchema,
  sessionListResponseSchema,
  sessionResponseSchema,
  updatePreferencesRequestSchema,
} from '@credenciador/shared';
import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

export class ProfileDto extends createZodDto(profileSchema) {}
export class UpdatePreferencesRequestDto extends createZodDto(updatePreferencesRequestSchema) {}
export class ChangePasswordRequestDto extends createZodDto(changePasswordRequestSchema) {}
export class ProfileSessionResponseDto extends createZodDto(sessionResponseSchema) {}
export class SessionListResponseDto extends createZodDto(sessionListResponseSchema) {}
export class RevokeOtherSessionsResponseDto extends createZodDto(revokeOtherSessionsResponseSchema) {}
export class SessionIdParamDto extends createZodDto(z.object({ id: idSchema })) {}
