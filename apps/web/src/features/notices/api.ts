import {
  noticeListResponseSchema,
  unreadCountSchema,
  type MarkNoticesReadRequest,
  type NoticeListResponse,
} from '@credenciador/shared';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '@/lib/api';

/** Raiz 'notices': o evento SSE `aviso:novo` invalida este domínio sozinho. */
export const noticeKeys = {
  all: ['notices'] as const,
  list: () => ['notices', 'list'] as const,
  unread: () => ['notices', 'unread'] as const,
};

const PAGE_SIZE = 20;

export function useNoticesList() {
  return useInfiniteQuery({
    queryKey: noticeKeys.list(),
    initialPageParam: 1,
    queryFn: ({ pageParam, signal }) =>
      apiFetch('/notices', { query: { page: pageParam, pageSize: PAGE_SIZE }, schema: noticeListResponseSchema, signal }),
    getNextPageParam: (last: NoticeListResponse) => (last.page < last.totalPages ? last.page + 1 : undefined),
  });
}

/** Contagem do sino (Início). */
export function useUnreadCount() {
  return useQuery({
    queryKey: noticeKeys.unread(),
    queryFn: ({ signal }) => apiFetch('/notices/unread-count', { schema: unreadCountSchema, signal }),
  });
}

export function useMarkRead() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: MarkNoticesReadRequest) =>
      apiFetch('/notices/read', { method: 'POST', body, schema: unreadCountSchema }),
    onSuccess: () => client.invalidateQueries({ queryKey: noticeKeys.all }),
  });
}
