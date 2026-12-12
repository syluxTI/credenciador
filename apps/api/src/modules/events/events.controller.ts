import { Body, Controller, Get, Param, Patch, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import {
  ROLE_GROUPS,
  type Event,
  type EventListResponse,
  type PublicConfig,
  type TicketCategoryListResponse,
} from '@credenciador/shared';
import type { Request } from 'express';
import { ZodResponse } from 'nestjs-zod';
import { API_VERSION } from '../../app.setup.js';
import type { AuthUser } from '../../common/auth/auth.types.js';
import { CurrentUser, Public, Roles } from '../../common/decorators/index.js';
import { AppConfig } from '../../config/app-config.js';
import {
  EventDto,
  EventIdParamDto,
  EventListResponseDto,
  PublicConfigDto,
  TicketCategoryListResponseDto,
  UpdateEventRequestDto,
} from './dto.js';
import { EventsService, toEventDto, toPublicEvent } from './events.service.js';

@ApiTags('events')
@Controller()
export class EventsController {
  constructor(
    private readonly events: EventsService,
    private readonly config: AppConfig,
  ) {}

  @Get('public/config')
  @Public()
  @ZodResponse({ status: 200, type: PublicConfigDto, description: 'Configuração pública (nada sensível)' })
  async publicConfig(): Promise<PublicConfig> {
    const event = await this.events.findDefault();
    const { env } = this.config;
    return {
      appName: env.APP_NAME,
      event: event ? toPublicEvent(event) : null,
      supportContact: env.SUPPORT_CONTACT ?? null,
      apiVersion: API_VERSION,
    };
  }

  // Declarada ANTES de events/:id para a rota estática vencer a dinâmica.
  @Get('events/current')
  @Roles(...ROLE_GROUPS.ALL_STAFF)
  @ZodResponse({ status: 200, type: EventDto, description: 'Evento em operação' })
  async current(): Promise<Event> {
    return toEventDto(await this.events.resolve());
  }

  @Get('events')
  @Roles('ADMIN')
  @ZodResponse({ status: 200, type: EventListResponseDto, description: 'Todos os eventos' })
  async list(): Promise<EventListResponse> {
    return { items: (await this.events.list()).map(toEventDto) };
  }

  @Patch('events/:id')
  @Roles('ADMIN')
  @ZodResponse({ status: 200, type: EventDto, description: 'Evento atualizado (auditado)' })
  async update(
    @Param() params: EventIdParamDto,
    @Body() body: UpdateEventRequestDto,
    @CurrentUser() user: AuthUser,
    @Req() request: Request,
  ): Promise<Event> {
    return toEventDto(await this.events.update(params.id, body, user, request));
  }

  @Get('events/:id/categories')
  @Roles(...ROLE_GROUPS.ALL_STAFF)
  @ZodResponse({ status: 200, type: TicketCategoryListResponseDto, description: 'Categorias do evento' })
  async categories(@Param() params: EventIdParamDto): Promise<TicketCategoryListResponse> {
    return { items: await this.events.listCategories(params.id) };
  }
}
