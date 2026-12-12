import {
  checkinReportSchema,
  financeReportSchema,
  panelOverviewSchema,
  salesReportSchema,
  type ReportPeriod,
} from '@credenciador/shared';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { apiFetch } from '@/lib/api';

/** Raiz 'reports': o SSE (check-in, venda paga, meta) invalida estas consultas sozinho. */
const options = { placeholderData: keepPreviousData, staleTime: 15_000 } as const;

export const useOverview = (period: ReportPeriod, enabled = true) =>
  useQuery({
    queryKey: ['reports', 'overview', period],
    queryFn: ({ signal }) => apiFetch('/reports/overview', { query: { period }, schema: panelOverviewSchema, signal }),
    enabled,
    ...options,
  });

export const useCheckinReport = (period: ReportPeriod, enabled = true) =>
  useQuery({
    queryKey: ['reports', 'checkins', period],
    queryFn: ({ signal }) => apiFetch('/reports/checkins', { query: { period }, schema: checkinReportSchema, signal }),
    enabled,
    ...options,
  });

export const useSalesReport = (period: ReportPeriod, enabled = true) =>
  useQuery({
    queryKey: ['reports', 'sales', period],
    queryFn: ({ signal }) => apiFetch('/reports/sales', { query: { period }, schema: salesReportSchema, signal }),
    enabled,
    ...options,
  });

export const useFinanceReport = (period: ReportPeriod, enabled = true) =>
  useQuery({
    queryKey: ['reports', 'finance', period],
    queryFn: ({ signal }) => apiFetch('/reports/finance', { query: { period }, schema: financeReportSchema, signal }),
    enabled,
    ...options,
  });
