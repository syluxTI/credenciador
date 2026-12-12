import {
  batchCreateUsersResponseSchema,
  accessDayListResponseSchema,
  createStaffUserRequestSchema,
  createStaffUserResponseSchema,
  idSchema,
  inviteLinkSchema,
  leaderListResponseSchema,
  listUsersQuerySchema,
  staffUserDetailSchema,
  staffUserSchema,
  updateStaffUserRequestSchema,
  userListResponseSchema,
} from '@credenciador/shared';
import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

export class StaffUserDto extends createZodDto(staffUserSchema) {}
export class StaffUserDetailDto extends createZodDto(staffUserDetailSchema) {}
export class UserListResponseDto extends createZodDto(userListResponseSchema) {}
export class ListUsersQueryDto extends createZodDto(listUsersQuerySchema) {}
export class CreateStaffUserRequestDto extends createZodDto(createStaffUserRequestSchema) {}
export class CreateStaffUserResponseDto extends createZodDto(createStaffUserResponseSchema) {}
export class UpdateStaffUserRequestDto extends createZodDto(updateStaffUserRequestSchema) {}
export class InviteLinkDto extends createZodDto(inviteLinkSchema) {}
export class AccessDayListResponseDto extends createZodDto(accessDayListResponseSchema) {}
export class LeaderListResponseDto extends createZodDto(leaderListResponseSchema) {}
export class BatchCreateUsersResponseDto extends createZodDto(batchCreateUsersResponseSchema) {}
export class UserIdParamDto extends createZodDto(z.object({ id: idSchema })) {}
