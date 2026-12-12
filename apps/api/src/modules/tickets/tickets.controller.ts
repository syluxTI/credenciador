import { Body, Controller, Get, HttpCode, Param, Post, Query, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { TicketDetail, TicketListResponse } from '@credenciador/shared';
import type { Request } from 'express';
import { ZodResponse } from 'nestjs-zod';
import type { AuthUser } from '../../common/auth/auth.types.js';
import { CurrentUser, Roles } from '../../common/decorators/index.js';
import {
  ListTicketsQueryDto,
  RevokeTicketRequestDto,
  TicketDetailDto,
  TicketIdParamDto,
  TicketListResponseDto,
} from './dto.js';
import { TicketsService } from './tickets.service.js';

/** Administração de ingressos. (GET /tickets/mine e POST /tickets/validate pertencem a outros módulos.) */
@ApiTags('tickets')
@Controller('tickets')
export class TicketsController {
  constructor(private readonly tickets: TicketsService) {}

  @Get()
  @Roles('ADMIN')
  @ZodResponse({ status: 200, type: TicketListResponseDto, description: 'Ingressos (paginado)' })
  list(@Query() query: ListTicketsQueryDto): Promise<TicketListResponse> {
    return this.tickets.list(query);
  }

  @Get(':id')
  @Roles('ADMIN')
  @ZodResponse({ status: 200, type: TicketDetailDto, description: 'Detalhe do ingresso' })
  detail(@Param() params: TicketIdParamDto): Promise<TicketDetail> {
    return this.tickets.detail(params.id);
  }

  @Post(':id/revoke')
  @HttpCode(200)
  @Roles('ADMIN')
  @ZodResponse({ status: 200, type: TicketDetailDto, description: 'Ingresso revogado (auditado)' })
  revoke(
    @Param() params: TicketIdParamDto,
    @Body() body: RevokeTicketRequestDto,
    @CurrentUser() user: AuthUser,
    @Req() request: Request,
  ): Promise<TicketDetail> {
    return this.tickets.revoke(params.id, body, user, request);
  }

  @Post(':id/restore')
  @HttpCode(200)
  @Roles('ADMIN')
  @ZodResponse({ status: 200, type: TicketDetailDto, description: 'Ingresso restaurado (auditado)' })
  restore(
    @Param() params: TicketIdParamDto,
    @CurrentUser() user: AuthUser,
    @Req() request: Request,
  ): Promise<TicketDetail> {
    return this.tickets.restore(params.id, user, request);
  }

  @Post(':id/reissue')
  @HttpCode(200)
  @Roles('ADMIN')
  @ZodResponse({ status: 200, type: TicketDetailDto, description: 'QR reemitido (auditado)' })
  reissue(
    @Param() params: TicketIdParamDto,
    @CurrentUser() user: AuthUser,
    @Req() request: Request,
  ): Promise<TicketDetail> {
    return this.tickets.reissue(params.id, user, request);
  }
}
