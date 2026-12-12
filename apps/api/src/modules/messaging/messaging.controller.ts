import { Body, Controller, Get, Param, Patch, Post, Query, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import {
  ROLE_GROUPS,
  type MessageTemplate,
  type MessageTemplateListResponse,
  type WhatsappCompose,
  type WhatsappContactCreated,
} from '@credenciador/shared';
import type { Request } from 'express';
import { ZodResponse } from 'nestjs-zod';
import type { AuthUser } from '../../common/auth/auth.types.js';
import { CurrentUser, Roles } from '../../common/decorators/index.js';
import { ComposeService } from './compose.service.js';
import {
  CreateMessageTemplateDto,
  CreateWhatsappContactDto,
  CustomerIdParamDto,
  MessageTemplateDto,
  MessageTemplateListResponseDto,
  TemplateIdParamDto,
  TemplateListQueryDto,
  UpdateMessageTemplateDto,
  WhatsappComposeDto,
  WhatsappComposeQueryDto,
  WhatsappContactCreatedDto,
} from './dto.js';
import { TemplatesService } from './templates.service.js';

/** WhatsApp por modelo (F6): modelos (CRUD do admin), prévia por participante e registro do envio. */
@ApiTags('messaging')
@Controller()
export class MessagingController {
  constructor(
    private readonly templates: TemplatesService,
    private readonly compose: ComposeService,
  ) {}

  @Get('message-templates')
  @Roles(...ROLE_GROUPS.CLIENT_DESK)
  @ZodResponse({ status: 200, type: MessageTemplateListResponseDto, description: 'Modelos de mensagem' })
  async list(@Query() query: TemplateListQueryDto, @CurrentUser() user: AuthUser): Promise<MessageTemplateListResponse> {
    return { items: await this.templates.list(user, query.includeInactive === 'true') };
  }

  @Post('message-templates')
  @Roles('ADMIN')
  @ZodResponse({ status: 201, type: MessageTemplateDto, description: 'Modelo criado (auditado)' })
  create(@Body() body: CreateMessageTemplateDto, @CurrentUser() user: AuthUser, @Req() request: Request): Promise<MessageTemplate> {
    return this.templates.create(body, user, request);
  }

  @Patch('message-templates/:id')
  @Roles('ADMIN')
  @ZodResponse({ status: 200, type: MessageTemplateDto, description: 'Modelo atualizado (auditado)' })
  update(
    @Param() params: TemplateIdParamDto,
    @Body() body: UpdateMessageTemplateDto,
    @CurrentUser() user: AuthUser,
    @Req() request: Request,
  ): Promise<MessageTemplate> {
    return this.templates.update(params.id, body, user, request);
  }

  @Get('participants/:customerId/whatsapp')
  @Roles(...ROLE_GROUPS.CLIENT_DESK)
  @ZodResponse({ status: 200, type: WhatsappComposeDto, description: 'Prévias dos modelos para o participante' })
  composeFor(
    @Param() params: CustomerIdParamDto,
    @Query() query: WhatsappComposeQueryDto,
    @CurrentUser() user: AuthUser,
  ): Promise<WhatsappCompose> {
    return this.compose.compose(params.customerId, query.orderId, user);
  }

  @Post('whatsapp-contacts')
  @Roles(...ROLE_GROUPS.CLIENT_DESK)
  @ZodResponse({ status: 201, type: WhatsappContactCreatedDto, description: 'Envio registrado' })
  registerContact(@Body() body: CreateWhatsappContactDto, @CurrentUser() user: AuthUser): Promise<WhatsappContactCreated> {
    return this.compose.registerContact(body, user);
  }
}
