import { Body, Controller, Get, Post, Put, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { EventResetBaseline, EventResetPreview, EventResetResult } from '@credenciador/shared';
import type { Request } from 'express';
import { ZodResponse } from 'nestjs-zod';
import type { AuthUser } from '../../common/auth/auth.types.js';
import { CurrentUser, Roles } from '../../common/decorators/index.js';
import { EventResetBaselineDto, EventResetBaselineRequestDto, EventResetPreviewDto, EventResetRequestDto, EventResetResultDto } from './dto.js';
import { EventResetService } from './event-reset.service.js';

/** Reset para o evento real (ver contracts/event-reset.ts). Rotas estáticas: não colidem com events/:id. */
@ApiTags('events')
@Controller('events/current')
export class EventResetController {
  constructor(private readonly reset: EventResetService) {}

  @Get('reset')
  @Roles('ADMIN')
  @ZodResponse({ status: 200, type: EventResetPreviewDto, description: 'Ponto de partida, prazo e prévia do reset' })
  preview(): Promise<EventResetPreview> {
    return this.reset.preview();
  }

  @Post('reset')
  @Roles('ADMIN')
  @ZodResponse({ status: 201, type: EventResetResultDto, description: 'Reset executado (auditado)' })
  run(@Body() _body: EventResetRequestDto, @CurrentUser() user: AuthUser, @Req() request: Request): Promise<EventResetResult> {
    return this.reset.reset(user, request);
  }

  @Put('reset-baseline')
  @Roles('ADMIN')
  @ZodResponse({ status: 200, type: EventResetBaselineDto, description: 'Ponto de partida = agora (auditado)' })
  setBaseline(@Body() _body: EventResetBaselineRequestDto, @CurrentUser() user: AuthUser, @Req() request: Request): Promise<EventResetBaseline> {
    return this.reset.setBaseline(user, request);
  }
}
