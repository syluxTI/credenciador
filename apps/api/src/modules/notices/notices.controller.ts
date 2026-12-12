import { Body, Controller, Get, HttpCode, Param, Post, Query, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import {
  ROLE_GROUPS,
  type Announcement,
  type AnnouncementListResponse,
  type AudienceCount,
  type NoticeListResponse,
  type UnreadCount,
} from '@credenciador/shared';
import type { Request } from 'express';
import { ZodResponse } from 'nestjs-zod';
import type { AuthUser } from '../../common/auth/auth.types.js';
import { CurrentUser, Roles } from '../../common/decorators/index.js';
import { AnnouncementsService } from './announcements.service.js';
import {
  AnnouncementDto,
  AnnouncementIdParamDto,
  AnnouncementListResponseDto,
  AudienceCountDto,
  AudienceCountQueryDto,
  CreateAnnouncementRequestDto,
  ListAnnouncementsQueryDto,
  ListNoticesQueryDto,
  MarkNoticesReadRequestDto,
  NoticeListResponseDto,
  UnreadCountDto,
} from './dto.js';
import { NoticesService } from './notices.service.js';

@ApiTags('notices')
@Controller()
export class NoticesController {
  constructor(
    private readonly notices: NoticesService,
    private readonly announcements: AnnouncementsService,
  ) {}

  @Get('notices')
  @Roles(...ROLE_GROUPS.ALL_STAFF)
  @ZodResponse({ status: 200, type: NoticeListResponseDto, description: 'Meus avisos' })
  list(@Query() query: ListNoticesQueryDto, @CurrentUser() user: AuthUser): Promise<NoticeListResponse> {
    return this.notices.list(user, query);
  }

  @Get('notices/unread-count')
  @Roles(...ROLE_GROUPS.ALL_STAFF)
  @ZodResponse({ status: 200, type: UnreadCountDto, description: 'Avisos não lidos' })
  async unread(@CurrentUser() user: AuthUser): Promise<UnreadCount> {
    return { unreadCount: await this.notices.unreadCount(user) };
  }

  @Post('notices/read')
  @HttpCode(200)
  @Roles(...ROLE_GROUPS.ALL_STAFF)
  @ZodResponse({ status: 200, type: UnreadCountDto, description: 'Marca como lidos' })
  async read(@Body() body: MarkNoticesReadRequestDto, @CurrentUser() user: AuthUser): Promise<UnreadCount> {
    return { unreadCount: await this.notices.markRead(user, body) };
  }

  // Estática antes das dinâmicas (/announcements/:id/cancel).
  @Get('announcements/audience-count')
  @Roles('ADMIN')
  @ZodResponse({ status: 200, type: AudienceCountDto, description: 'Pessoas ativas no público' })
  async audienceCount(@Query() query: AudienceCountQueryDto): Promise<AudienceCount> {
    return { count: await this.announcements.audienceCount(query.roles) };
  }

  @Get('announcements')
  @Roles('ADMIN')
  @ZodResponse({ status: 200, type: AnnouncementListResponseDto, description: 'Comunicados do dia e agendados' })
  listAnnouncements(@Query() query: ListAnnouncementsQueryDto): Promise<AnnouncementListResponse> {
    return this.announcements.list(query.day);
  }

  @Post('announcements')
  @Roles('ADMIN')
  @ZodResponse({ status: 201, type: AnnouncementDto, description: 'Comunicado enviado ou agendado (auditado)' })
  create(
    @Body() body: CreateAnnouncementRequestDto,
    @CurrentUser() user: AuthUser,
    @Req() request: Request,
  ): Promise<Announcement> {
    return this.announcements.create(body, user, request);
  }

  @Post('announcements/:id/cancel')
  @HttpCode(200)
  @Roles('ADMIN')
  @ZodResponse({ status: 200, type: AnnouncementDto, description: 'Agendado cancelado (auditado)' })
  cancel(
    @Param() params: AnnouncementIdParamDto,
    @CurrentUser() user: AuthUser,
    @Req() request: Request,
  ): Promise<Announcement> {
    return this.announcements.cancel(params.id, user, request);
  }
}
