import {
  announcementListResponseSchema,
  announcementSchema,
  audienceCountQuerySchema,
  audienceCountSchema,
  createAnnouncementRequestSchema,
  idSchema,
  listAnnouncementsQuerySchema,
  listNoticesQuerySchema,
  markNoticesReadRequestSchema,
  noticeListResponseSchema,
  unreadCountSchema,
} from '@credenciador/shared';
import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

export class ListNoticesQueryDto extends createZodDto(listNoticesQuerySchema) {}
export class NoticeListResponseDto extends createZodDto(noticeListResponseSchema) {}
export class UnreadCountDto extends createZodDto(unreadCountSchema) {}
export class MarkNoticesReadRequestDto extends createZodDto(markNoticesReadRequestSchema) {}
export class CreateAnnouncementRequestDto extends createZodDto(createAnnouncementRequestSchema) {}
export class AnnouncementDto extends createZodDto(announcementSchema) {}
export class ListAnnouncementsQueryDto extends createZodDto(listAnnouncementsQuerySchema) {}
export class AnnouncementListResponseDto extends createZodDto(announcementListResponseSchema) {}
export class AudienceCountQueryDto extends createZodDto(audienceCountQuerySchema) {}
export class AudienceCountDto extends createZodDto(audienceCountSchema) {}
export class AnnouncementIdParamDto extends createZodDto(z.object({ id: idSchema })) {}
