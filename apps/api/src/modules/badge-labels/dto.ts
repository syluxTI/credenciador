import {
  badgeLabelSchema,
  batchBadgeLabelsRequestSchema,
  batchBadgeLabelsResponseSchema,
  claimPrintJobRequestSchema,
  claimPrintJobResponseSchema,
  createPrintJobRequestSchema,
  doorTicketViewSchema,
  printJobIdParamSchema,
  printJobSchema,
  printStationHeartbeatRequestSchema,
  printStationHeartbeatResponseSchema,
  printStationIdParamSchema,
  printStationListResponseSchema,
  reportPrintJobResultRequestSchema,
  idSchema,
  recordBadgeLabelPrintsRequestSchema,
  recordBadgeLabelPrintsResponseSchema,
} from '@credenciador/shared';
import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

export class BadgeLabelDto extends createZodDto(badgeLabelSchema) {}
export class RecordBadgeLabelPrintsDto extends createZodDto(recordBadgeLabelPrintsRequestSchema) {}
export class RecordBadgeLabelPrintsResponseDto extends createZodDto(recordBadgeLabelPrintsResponseSchema) {}
export class BatchBadgeLabelsDto extends createZodDto(batchBadgeLabelsRequestSchema) {}
export class BatchBadgeLabelsResponseDto extends createZodDto(batchBadgeLabelsResponseSchema) {}
export class BadgeLabelTicketParamDto extends createZodDto(z.object({ ticketId: idSchema })) {}
export class DoorTicketViewDto extends createZodDto(doorTicketViewSchema) {}
export class PrintStationIdParamDto extends createZodDto(printStationIdParamSchema) {}
export class PrintStationHeartbeatDto extends createZodDto(printStationHeartbeatRequestSchema) {}
export class PrintStationHeartbeatResponseDto extends createZodDto(printStationHeartbeatResponseSchema) {}
export class PrintStationListResponseDto extends createZodDto(printStationListResponseSchema) {}
export class PrintJobDto extends createZodDto(printJobSchema) {}
export class PrintJobIdParamDto extends createZodDto(printJobIdParamSchema) {}
export class CreatePrintJobDto extends createZodDto(createPrintJobRequestSchema) {}
export class ClaimPrintJobDto extends createZodDto(claimPrintJobRequestSchema) {}
export class ClaimPrintJobResponseDto extends createZodDto(claimPrintJobResponseSchema) {}
export class ReportPrintJobResultDto extends createZodDto(reportPrintJobResultRequestSchema) {}
