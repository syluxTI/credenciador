import { Body, Controller, Delete, Get, HttpCode, Param, Post, Put, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import {
  ROLE_GROUPS,
  type AccessMessage,
  type AccessMessagesOverview,
  type BulkAccessMessagesResponse,
  type CancelAccessMessagesResponse,
  type WhatsappConnection,
} from '@credenciador/shared';
import type { Request } from 'express';
import { ZodResponse } from 'nestjs-zod';
import type { AuthUser } from '../../common/auth/auth.types.js';
import { CurrentUser, Roles } from '../../common/decorators/index.js';
import {
  AccessMessageDto,
  AccessMessagesOverviewDto,
  BulkAccessMessagesRequestDto,
  BulkAccessMessagesResponseDto,
  CancelAccessMessagesResponseDto,
  SaveWhatsappConnectionRequestDto,
  UserIdParamDto,
  WhatsappConnectionDto,
} from './dto.js';
import { StaffAccessService } from './staff-access.service.js';
import { WhatsappConnectionService } from './whatsapp-connection.service.js';

@ApiTags('whatsapp')
@Controller('whatsapp/connection')
@Roles(...ROLE_GROUPS.ADMIN)
export class WhatsappConnectionController {
  constructor(private readonly connection: WhatsappConnectionService) {}

  @Get()
  @ZodResponse({ status: 200, type: WhatsappConnectionDto, description: 'Conexão com a uazapi e estado ao vivo' })
  get(): Promise<WhatsappConnection> {
    return this.connection.describe();
  }

  @Put()
  @ZodResponse({ status: 200, type: WhatsappConnectionDto, description: 'Conexão salva e testada' })
  save(
    @Body() body: SaveWhatsappConnectionRequestDto,
    @CurrentUser() actor: AuthUser,
    @Req() request: Request,
  ): Promise<WhatsappConnection> {
    return this.connection.save(body, actor, request);
  }

  @Delete()
  @ZodResponse({ status: 200, type: WhatsappConnectionDto, description: 'Conexão salva removida (volta ao ambiente, se houver)' })
  remove(@CurrentUser() actor: AuthUser, @Req() request: Request): Promise<WhatsappConnection> {
    return this.connection.remove(actor, request);
  }
}

/**
 * Envio do acesso da equipe pelo WhatsApp. Controller em `users`, registrado ANTES do UsersModule para que as
 * rotas estáticas (`/users/access-messages*`) não caiam em `/users/:id`.
 */
@ApiTags('users')
@Controller('users')
@Roles(...ROLE_GROUPS.ADMIN)
export class StaffAccessController {
  constructor(private readonly access: StaffAccessService) {}

  @Get('access-messages')
  @ZodResponse({ status: 200, type: AccessMessagesOverviewDto, description: 'Fila e alvos do envio em massa' })
  overview(): Promise<AccessMessagesOverview> {
    return this.access.overview();
  }

  @Post('access-messages/bulk')
  @HttpCode(200)
  @ZodResponse({ status: 200, type: BulkAccessMessagesResponseDto, description: 'Envios enfileirados' })
  bulk(
    @Body() _body: BulkAccessMessagesRequestDto,
    @CurrentUser() actor: AuthUser,
    @Req() request: Request,
  ): Promise<BulkAccessMessagesResponse> {
    return this.access.enqueueBulk(actor, request);
  }

  @Post('access-messages/cancel')
  @HttpCode(200)
  @ZodResponse({ status: 200, type: CancelAccessMessagesResponseDto, description: 'Envios na fila cancelados' })
  cancel(): Promise<CancelAccessMessagesResponse> {
    return this.access.cancelQueued();
  }

  @Post(':id/access-message')
  @HttpCode(200)
  @ZodResponse({ status: 200, type: AccessMessageDto, description: 'Envio enfileirado' })
  one(@Param() params: UserIdParamDto, @CurrentUser() actor: AuthUser, @Req() request: Request): Promise<AccessMessage> {
    return this.access.enqueueOne(params.id, actor, request);
  }
}
