import {
  importListResponseSchema,
  importRowListResponseSchema,
  importSchema,
  type Import,
  type ListImportRowsInput,
  type ListImportsInput,
  type SetImportMappingInput,
} from '@credenciador/shared';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch, type QueryParams } from '@/lib/api';
import { queryKeys } from '@/lib/query-keys';
import { uploadImportFile, type UploadParams } from './upload';

export function useImports(params: ListImportsInput) {
  return useQuery({
    queryKey: queryKeys.imports.list(params as QueryParams),
    queryFn: ({ signal }) =>
      apiFetch('/imports', { query: params as QueryParams, schema: importListResponseSchema, signal }),
    placeholderData: keepPreviousData,
    // Atualiza sozinha enquanto alguma importação está sendo processada.
    refetchInterval: (query) => (query.state.data?.items.some((item) => item.status === 'PROCESSING') ? 2000 : false),
  });
}

/** Importação com consulta a cada 1 s enquanto PROCESSING. */
export function useImport(id: string) {
  return useQuery({
    queryKey: queryKeys.imports.detail(id),
    queryFn: ({ signal }) => apiFetch(`/imports/${id}`, { schema: importSchema, signal }),
    refetchInterval: (query) => (query.state.data?.status === 'PROCESSING' ? 1000 : false),
  });
}

export function useImportRows(id: string, params: ListImportRowsInput, enabled = true) {
  return useQuery({
    queryKey: [...queryKeys.imports.detail(id), 'rows', params] as const,
    queryFn: ({ signal }) =>
      apiFetch(`/imports/${id}/rows`, { query: params as QueryParams, schema: importRowListResponseSchema, signal }),
    placeholderData: keepPreviousData,
    enabled,
  });
}

export function useUploadImport() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (params: UploadParams) => uploadImportFile(params),
    onSuccess: (imp) => {
      client.setQueryData(queryKeys.imports.detail(imp.id), imp);
      void client.invalidateQueries({ queryKey: queryKeys.imports.all });
    },
  });
}

function useImportAction(id: string, run: () => Promise<Import>) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: run,
    onSuccess: (imp) => {
      client.setQueryData(queryKeys.imports.detail(id), imp);
      void client.invalidateQueries({ queryKey: queryKeys.imports.all });
    },
  });
}

export function useSetMapping(id: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: SetImportMappingInput) =>
      apiFetch(`/imports/${id}/mapping`, { method: 'PUT', body, schema: importSchema }),
    onSuccess: (imp) => {
      client.setQueryData(queryKeys.imports.detail(id), imp);
      void client.invalidateQueries({ queryKey: [...queryKeys.imports.detail(id), 'rows'] });
      void client.invalidateQueries({ queryKey: queryKeys.imports.all });
    },
  });
}

export const useConfirmImport = (id: string) =>
  useImportAction(id, () => apiFetch(`/imports/${id}/confirm`, { method: 'POST', schema: importSchema }));

export const useCancelImport = (id: string) =>
  useImportAction(id, () => apiFetch(`/imports/${id}/cancel`, { method: 'POST', schema: importSchema }));
