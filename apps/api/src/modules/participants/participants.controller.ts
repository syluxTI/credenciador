import { Body, Controller, Get, HttpCode, Param, Patch, Post, Query, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import {
  ROLE_GROUPS,
  type ParticipantDetail,
  type ParticipantListResponse,
  type RevealParticipantDocumentResponse,
} from '@credenciador/shared';
import type { Request } from 'express';
import { ZodResponse } from 'nestjs-zod';
import type { AuthUser } from '../../common/auth/auth.types.js';
import { CurrentUser, Roles } from '../../common/decorators/index.js';
import {
  CustomerIdParamDto,
  ListParticipantsQueryDto,
  LookupParticipantByQrDto,
  ParticipantDetailDto,
  ParticipantListResponseDto,
  RevealParticipantDocumentResponseDto,
  UpdateParticipantPhoneDto,
} from './dto.js';
import { ParticipantsService } from './participants.service.js';

/** Clientes ativos e ficha (F5). Rotas estáticas antes das dinâmicas. */
@ApiTags('participants')
@Controller('participants')
export class ParticipantsController {
  constructor(private readonly participants: ParticipantsService) {}

  @Get()
  @Roles(...ROLE_GROUPS.CLIENT_DESK)
  @ZodResponse({ status: 200, type: ParticipantListResponseDto, description: 'Participantes (ativos hoje por padrão)' })
  list(@Query() query: ListParticipantsQueryDto): Promise<ParticipantListResponse> {
    return this.participants.list(query);
  }

  @Post('lookup-qr')
  @HttpCode(200)
  @Roles(...ROLE_GROUPS.CLIENT_DESK)
  @ZodResponse({ status: 200, type: ParticipantDetailDto, description: 'Participante do crachá lido (sem check-in)' })
  lookupQr(@Body() body: LookupParticipantByQrDto): Promise<ParticipantDetail> {
    return this.participants.lookupByQr(body.payload);
  }

  @Get(':customerId')
  @Roles(...ROLE_GROUPS.CLIENT_DESK)
  @ZodResponse({ status: 200, type: ParticipantDetailDto, description: 'Ficha do participante' })
  detail(@Param() params: CustomerIdParamDto): Promise<ParticipantDetail> {
    return this.participants.detail(params.customerId);
  }

  @Patch(':customerId/phone')
  @Roles(...ROLE_GROUPS.CLIENT_DESK)
  @ZodResponse({ status: 200, type: ParticipantDetailDto, description: 'WhatsApp corrigido (auditado)' })
  updatePhone(
    @Param() params: CustomerIdParamDto,
    @Body() body: UpdateParticipantPhoneDto,
    @CurrentUser() user: AuthUser,
    @Req() request: Request,
  ): Promise<ParticipantDetail> {
    return this.participants.updatePhone(params.customerId, body.phone, user, request);
  }

  @Post(':customerId/reveal-document')
  @HttpCode(200)
  @Roles(...ROLE_GROUPS.CLIENT_DESK)
  @ZodResponse({ status: 200, type: RevealParticipantDocumentResponseDto, description: 'CPF completo (auditado)' })
  revealDocument(
    @Param() params: CustomerIdParamDto,
    @CurrentUser() user: AuthUser,
    @Req() request: Request,
  ): Promise<RevealParticipantDocumentResponse> {
    return this.participants.revealDocument(params.customerId, user, request);
  }
}
