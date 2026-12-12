import { Body, Controller, Delete, Get, HttpCode, Param, Post, Put, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type {
  BadgeLabel,
  BatchBadgeLabelsResponse,
  ClaimPrintJobResponse,
  DoorTicketView,
  PrintJob,
  PrintStationHeartbeatResponse,
  PrintStationListResponse,
  RecordBadgeLabelPrintsResponse,
} from '@credenciador/shared';
import { ROLE_GROUPS } from '@credenciador/shared';
import type { Request } from 'express';
import { ZodResponse } from 'nestjs-zod';
import type { AuthUser } from '../../common/auth/auth.types.js';
import { CurrentUser, Roles } from '../../common/decorators/index.js';
import { BadgeLabelsService } from './badge-labels.service.js';
import { PrintJobsService } from './print-jobs.service.js';
import {
  BadgeLabelDto,
  BadgeLabelTicketParamDto,
  BatchBadgeLabelsDto,
  BatchBadgeLabelsResponseDto,
  ClaimPrintJobDto,
  ClaimPrintJobResponseDto,
  CreatePrintJobDto,
  DoorTicketViewDto,
  PrintJobDto,
  PrintJobIdParamDto,
  PrintStationHeartbeatDto,
  PrintStationHeartbeatResponseDto,
  PrintStationIdParamDto,
  PrintStationListResponseDto,
  ReportPrintJobResultDto,
  RecordBadgeLabelPrintsDto,
  RecordBadgeLabelPrintsResponseDto,
} from './dto.js';

/** Etiqueta do crachá (docs/mirante/README.md §3). */
@ApiTags('badge-labels')
@Controller('badge-labels')
export class BadgeLabelsController {
  constructor(
    private readonly service: BadgeLabelsService,
    private readonly jobs: PrintJobsService,
  ) {}

  @Get('tickets/:ticketId')
  @Roles(...ROLE_GROUPS.CHECKIN)
  @ZodResponse({ status: 200, type: BadgeLabelDto, description: 'Dados da etiqueta do crachá' })
  get(@Param() params: BadgeLabelTicketParamDto): Promise<BadgeLabel> {
    return this.service.get(params.ticketId);
  }

  @Post('prints')
  @HttpCode(201)
  @Roles(...ROLE_GROUPS.CHECKIN)
  @ZodResponse({ status: 201, type: RecordBadgeLabelPrintsResponseDto, description: 'Impressão registrada' })
  record(
    @Body() body: RecordBadgeLabelPrintsDto,
    @CurrentUser() user: AuthUser,
    @Req() request: Request,
  ): Promise<RecordBadgeLabelPrintsResponse> {
    return this.service.record(body, user, request);
  }

  @Post('batch')
  @HttpCode(200)
  @Roles('ADMIN')
  @ZodResponse({ status: 200, type: BatchBadgeLabelsResponseDto, description: 'Lote de etiquetas' })
  batch(
    @Body() body: BatchBadgeLabelsDto,
    @CurrentUser() user: AuthUser,
    @Req() request: Request,
  ): Promise<BatchBadgeLabelsResponse> {
    return this.service.batch(body, user, request);
  }

  @Get('tickets/:ticketId/view')
  @Roles(...ROLE_GROUPS.CHECKIN)
  @ZodResponse({ status: 200, type: DoorTicketViewDto, description: 'Tela do ingresso do credenciador' })
  view(@Param() params: BadgeLabelTicketParamDto, @CurrentUser() user: AuthUser): Promise<DoorTicketView> {
    return this.service.view(params.ticketId, user);
  }

  @Put('stations/:stationId')
  @Roles(...ROLE_GROUPS.CHECKIN)
  @ZodResponse({ status: 200, type: PrintStationHeartbeatResponseDto, description: 'Computador de impressão anunciado' })
  heartbeat(
    @Param() params: PrintStationIdParamDto,
    @Body() body: PrintStationHeartbeatDto,
    @CurrentUser() user: AuthUser,
  ): Promise<PrintStationHeartbeatResponse> {
    return this.jobs.heartbeat(params.stationId, body.name, body.printer || null, body.printers ?? [], user);
  }

  @Delete('stations/:stationId')
  @HttpCode(204)
  @Roles(...ROLE_GROUPS.CHECKIN)
  removeStation(@Param() params: PrintStationIdParamDto, @CurrentUser() user: AuthUser): Promise<void> {
    return this.jobs.removeStation(params.stationId, user);
  }

  @Get('stations')
  @Roles(...ROLE_GROUPS.CHECKIN)
  @ZodResponse({ status: 200, type: PrintStationListResponseDto, description: 'Computadores de impressão online' })
  stations(): Promise<PrintStationListResponse> {
    return this.jobs.listStations();
  }

  @Post('print-jobs')
  @HttpCode(201)
  @Roles(...ROLE_GROUPS.CHECKIN)
  @ZodResponse({ status: 201, type: PrintJobDto, description: 'Trabalho de impressão' })
  createJob(@Body() body: CreatePrintJobDto, @CurrentUser() user: AuthUser): Promise<PrintJob> {
    return this.jobs.create(body, user);
  }

  @Get('print-jobs/:jobId')
  @Roles(...ROLE_GROUPS.CHECKIN)
  @ZodResponse({ status: 200, type: PrintJobDto, description: 'Trabalho de impressão' })
  job(@Param() params: PrintJobIdParamDto, @CurrentUser() user: AuthUser): Promise<PrintJob> {
    return this.jobs.get(params.jobId, user);
  }

  @Post('print-jobs/:jobId/claim')
  @HttpCode(200)
  @Roles(...ROLE_GROUPS.CHECKIN)
  @ZodResponse({ status: 200, type: ClaimPrintJobResponseDto, description: 'Trabalho pego, com a etiqueta' })
  claim(
    @Param() params: PrintJobIdParamDto,
    @Body() body: ClaimPrintJobDto,
    @CurrentUser() user: AuthUser,
  ): Promise<ClaimPrintJobResponse> {
    return this.jobs.claim(params.jobId, body, user);
  }

  @Post('print-jobs/:jobId/result')
  @HttpCode(200)
  @Roles(...ROLE_GROUPS.CHECKIN)
  @ZodResponse({ status: 200, type: PrintJobDto, description: 'Resultado da impressão registrado' })
  result(
    @Param() params: PrintJobIdParamDto,
    @Body() body: ReportPrintJobResultDto,
    @CurrentUser() user: AuthUser,
    @Req() request: Request,
  ): Promise<PrintJob> {
    return this.jobs.result(params.jobId, body, user, request);
  }
}
