import {
  checkinReportSchema,
  exportDatasetSchema,
  financeReportSchema,
  panelOverviewSchema,
  reportQuerySchema,
  salesReportSchema,
} from '@credenciador/shared';
import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

export class ReportQueryDto extends createZodDto(reportQuerySchema) {}
export class ExportParamDto extends createZodDto(z.object({ dataset: exportDatasetSchema })) {}
export class PanelOverviewDto extends createZodDto(panelOverviewSchema) {}
export class CheckinReportDto extends createZodDto(checkinReportSchema) {}
export class SalesReportDto extends createZodDto(salesReportSchema) {}
export class FinanceReportDto extends createZodDto(financeReportSchema) {}
