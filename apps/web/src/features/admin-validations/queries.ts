import {
  checkinIncidentListResponseSchema,
  userListResponseSchema,
  validationListResponseSchema,
  type ListCheckinIncidentsInput,
  type ListValidationsInput,
} from '@credenciador/shared';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { apiFetch, type QueryParams } from '@/lib/api';
import { queryKeys } from '@/lib/query-keys';

export function useValidations(params: ListValidationsInput) {
  return useQuery({
    queryKey: queryKeys.validations.list(params as QueryParams),
    queryFn: ({ signal }) =>
      apiFetch('/validations', { query: params as QueryParams, schema: validationListResponseSchema, signal }),
    placeholderData: keepPreviousData,
  });
}

/** Equipe (administradores e credenciadores) para o filtro "Credenciador". */
export function useStaffOptions() {
  return useQuery({
    queryKey: queryKeys.users.list({ scope: 'filter', pageSize: 100 }),
    queryFn: ({ signal }) =>
      apiFetch('/users', { query: { pageSize: 100, sort: 'name' }, schema: userListResponseSchema, signal }),
    staleTime: 60_000,
  });
}

export function useIncidents(params: ListCheckinIncidentsInput, enabled = true) {
  return useQuery({
    queryKey: ['checkin', 'incidents', params],
    queryFn: ({ signal }) =>
      apiFetch('/checkin/incidents', { query: params as QueryParams, schema: checkinIncidentListResponseSchema, signal }),
    placeholderData: keepPreviousData,
    enabled,
  });
}
