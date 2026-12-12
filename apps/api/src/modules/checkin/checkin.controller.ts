import { Body, Controller, Get, HttpCode, Post, Query, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type {
  CheckinCorrectionResponse,
  CheckinIncident,
  CheckinIncidentListResponse,
  CheckinSummary,
} from '@credenciador/shared';
import { ROLE_GROUPS } from '@credenciador/shared';
import type { Request } from 'express';
import { ZodResponse } from 'nestjs-zod';
import type { AuthUser } from '../../common/auth/auth.types.js';
import { CurrentUser, Roles } from '../../common/decorators/index.js';
import { CheckinService } from './checkin.service.js';
import {
  CheckinCorrectionDto,
  CheckinCorrectionResponseDto,
  CheckinIncidentDto,
  CheckinIncidentListResponseDto,
  CheckinSummaryDto,
  CreateCheckinIncidentDto,
  ListCheckinIncidentsQueryDto,
} from './dto.js';

/** Resumo da porta, ocorrências e correção de cadastro (docs/mirante/README.md §3). */
@ApiTags('checkin')
@Controller('checkin')
export class CheckinController {
  constructor(private readonly service: CheckinService) {}

  @Get('summary')
  @Roles(...ROLE_GROUPS.CHECKIN)
  @ZodResponse({ status: 200, type: CheckinSummaryDto, description: 'Presentes hoje e últimas leituras' })
  summary(@CurrentUser() user: AuthUser): Promise<CheckinSummary> {
    return this.service.summary(user);
  }

  @Post('incidents')
  @HttpCode(201)
  @Roles(...ROLE_GROUPS.CHECKIN)
  @ZodResponse({ status: 201, type: CheckinIncidentDto, description: 'Pessoa fora da base registrada' })
  createIncident(
    @Body() body: CreateCheckinIncidentDto,
    @CurrentUser() user: AuthUser,
    @Req() request: Request,
  ): Promise<CheckinIncident> {
    return this.service.createIncident(body, user, request);
  }

  @Get('incidents')
  @Roles('ADMIN')
  @ZodResponse({ status: 200, type: CheckinIncidentListResponseDto, description: 'Ocorrências do credenciamento' })
  listIncidents(@Query() query: ListCheckinIncidentsQueryDto): Promise<CheckinIncidentListResponse> {
    return this.service.listIncidents(query);
  }

  @Post('corrections')
  @HttpCode(200)
  @Roles(...ROLE_GROUPS.CHECKIN)
  @ZodResponse({ status: 200, type: CheckinCorrectionResponseDto, description: 'Cadastro corrigido' })
  correct(
    @Body() body: CheckinCorrectionDto,
    @CurrentUser() user: AuthUser,
    @Req() request: Request,
  ): Promise<CheckinCorrectionResponse> {
    return this.service.correct(body, user, request);
  }
}
