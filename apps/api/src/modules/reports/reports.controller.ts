import { Controller, Get, Header, Param, Query, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { type CheckinReport, type FinanceReport, type PanelOverview, type SalesReport, ROLE_GROUPS } from '@credenciador/shared';
import type { Request } from 'express';
import { ZodResponse } from 'nestjs-zod';
import type { AuthUser } from '../../common/auth/auth.types.js';
import { CurrentUser, RawResponse, Roles } from '../../common/decorators/index.js';
import { CheckinReportDto, ExportParamDto, FinanceReportDto, PanelOverviewDto, ReportQueryDto, SalesReportDto } from './dto.js';
import { ReportExportsService } from './report-exports.service.js';
import { ReportsService } from './reports.service.js';

@ApiTags('reports')
@Controller('reports')
export class ReportsController {
  constructor(
    private readonly reports: ReportsService,
    private readonly exports: ReportExportsService,
  ) {}

  @Get('overview')
  @Roles(...ROLE_GROUPS.ADMIN)
  @ZodResponse({ status: 200, type: PanelOverviewDto, description: 'Visão geral do painel' })
  overview(@Query() query: ReportQueryDto, @CurrentUser() user: AuthUser): Promise<PanelOverview> {
    return this.reports.overview(query.period, user);
  }

  @Get('checkins')
  @Roles(...ROLE_GROUPS.ADMIN)
  @ZodResponse({ status: 200, type: CheckinReportDto, description: 'Relatório de credenciamento' })
  checkins(@Query() query: ReportQueryDto): Promise<CheckinReport> {
    return this.reports.checkins(query.period);
  }

  @Get('sales')
  @Roles(...ROLE_GROUPS.REPORTS)
  @ZodResponse({ status: 200, type: SalesReportDto, description: 'Relatório de vendas (líder: só o time)' })
  sales(@Query() query: ReportQueryDto, @CurrentUser() user: AuthUser): Promise<SalesReport> {
    return this.reports.sales(query.period, user);
  }

  @Get('finance')
  @Roles(...ROLE_GROUPS.ADMIN)
  @ZodResponse({ status: 200, type: FinanceReportDto, description: 'Relatório financeiro' })
  finance(@Query() query: ReportQueryDto): Promise<FinanceReport> {
    return this.reports.finance(query.period);
  }

  @Get('export/:dataset')
  @Roles(...ROLE_GROUPS.ADMIN)
  @RawResponse()
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @Header('Cache-Control', 'no-store')
  async export(
    @Param() params: ExportParamDto,
    @Query() query: ReportQueryDto,
    @CurrentUser() user: AuthUser,
    @Req() request: Request,
  ): Promise<string> {
    const res = request.res;
    res?.setHeader('Content-Disposition', `attachment; filename="mirante-${params.dataset}-${query.period.toLowerCase()}.csv"`);
    return this.exports.export(params.dataset, query.period, user, request);
  }
}
