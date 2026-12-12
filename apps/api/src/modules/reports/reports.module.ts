import { Module } from '@nestjs/common';
import { GoalModule } from '../goal/goal.module.js';
import { RankingModule } from '../ranking/ranking.module.js';
import { EventsModule } from '../events/events.module.js';
import { ReportExportsService } from './report-exports.service.js';
import { ReportMetricsService } from './report-metrics.service.js';
import { ReportsController } from './reports.controller.js';
import { ReportsService } from './reports.service.js';

/** Painel e relatórios (/reports/*): visão geral, credenciamento, vendas, financeiro e exportações CSV. */
@Module({
  imports: [EventsModule, GoalModule, RankingModule],
  controllers: [ReportsController],
  providers: [ReportsService, ReportMetricsService, ReportExportsService],
})
export class ReportsModule {}
