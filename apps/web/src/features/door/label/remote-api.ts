import {
  claimPrintJobResponseSchema,
  printJobSchema,
  printStationHeartbeatResponseSchema,
  printStationListResponseSchema,
  type ClaimPrintJobResponse,
  type PrintJob,
  type PrintJobKind,
  type PrintStationHeartbeatResponse,
  type PrintStationListResponse,
} from '@credenciador/shared';
import { apiFetch } from '@/lib/api';

export function heartbeatStation(
  stationId: string,
  name: string,
  printer: string | null = null,
  printers: readonly string[] = [],
): Promise<PrintStationHeartbeatResponse> {
  return apiFetch(`/badge-labels/stations/${stationId}`, {
    method: 'PUT',
    body: { name, ...(printer ? { printer } : {}), ...(printers.length > 0 ? { printers: [...printers] } : {}) },
    schema: printStationHeartbeatResponseSchema,
  });
}

export async function deleteStation(stationId: string): Promise<void> {
  await apiFetch(`/badge-labels/stations/${stationId}`, { method: 'DELETE', onUnauthorized: 'throw' });
}

export function fetchStations(signal?: AbortSignal): Promise<PrintStationListResponse> {
  return apiFetch('/badge-labels/stations', { schema: printStationListResponseSchema, signal });
}

export interface CreateJobInput {
  ticketId: string;
  stationId: string | null;
  kind: PrintJobKind;
  validationId?: string | undefined;
  printerName?: string | null | undefined;
  clientRequestId: string;
}

export function createPrintJob(input: CreateJobInput): Promise<PrintJob> {
  const { validationId, printerName, ...rest } = input;
  return apiFetch('/badge-labels/print-jobs', {
    method: 'POST',
    body: { ...rest, ...(validationId ? { validationId } : {}), ...(printerName && rest.stationId ? { printerName } : {}) },
    schema: printJobSchema,
  });
}

export function fetchPrintJob(jobId: string, signal?: AbortSignal): Promise<PrintJob> {
  return apiFetch(`/badge-labels/print-jobs/${jobId}`, { schema: printJobSchema, signal });
}

export function claimPrintJob(jobId: string, stationId: string): Promise<ClaimPrintJobResponse> {
  return apiFetch(`/badge-labels/print-jobs/${jobId}/claim`, {
    method: 'POST',
    body: { stationId },
    schema: claimPrintJobResponseSchema,
  });
}

export function reportPrintJobResult(
  jobId: string,
  body: { stationId: string; ok: boolean; error?: string; printerName?: string },
): Promise<PrintJob> {
  return apiFetch(`/badge-labels/print-jobs/${jobId}/result`, { method: 'POST', body, schema: printJobSchema });
}
