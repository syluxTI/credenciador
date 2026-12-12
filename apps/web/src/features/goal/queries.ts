import {
  goalStatusSchema,
  mySalesSchema,
  rankingSchema,
  milestoneSchema,
  type CreateMilestoneRequest,
  type RankingSort,
  type ReportPeriod,
  type UpdateMilestoneRequest,
} from '@credenciador/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '@/lib/api';

/**
 * Chaves: raízes 'goal', 'ranking' e 'my-sales' (o SSE invalida esses domínios sozinho, ver lib/sse-invalidation.ts).
 * O intervalo de atualização é só uma rede de segurança caso o tempo real caia.
 */
export const goalKeys = {
  status: () => ['goal', 'status'] as const,
  ranking: (period: ReportPeriod, sort: RankingSort, limit: number) => ['ranking', period, sort, limit] as const,
  mySales: (period: ReportPeriod) => ['my-sales', period] as const,
};

export function useGoal(options: { refetchInterval?: number } = {}) {
  return useQuery({
    queryKey: goalKeys.status(),
    queryFn: () => apiFetch('/goal', { schema: goalStatusSchema }),
    refetchInterval: options.refetchInterval ?? 15_000,
  });
}

export function useRanking(period: ReportPeriod, sort: RankingSort, limit = 50, refetchInterval = 20_000) {
  return useQuery({
    queryKey: goalKeys.ranking(period, sort, limit),
    queryFn: () => apiFetch('/ranking', { schema: rankingSchema, query: { period, sort, limit } }),
    refetchInterval,
  });
}

export function useMySales(period: ReportPeriod) {
  return useQuery({
    queryKey: goalKeys.mySales(period),
    queryFn: () => apiFetch('/sales/mine', { schema: mySalesSchema, query: { period } }),
    refetchInterval: 30_000,
  });
}

function useInvalidateGoal() {
  const client = useQueryClient();
  return () => client.invalidateQueries({ queryKey: ['goal'] });
}

export function useCreateMilestone() {
  const invalidate = useInvalidateGoal();
  return useMutation({
    mutationFn: (body: CreateMilestoneRequest) =>
      apiFetch('/goal/milestones', { method: 'POST', body, schema: milestoneSchema }),
    onSuccess: invalidate,
  });
}

export function useUpdateMilestone() {
  const invalidate = useInvalidateGoal();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: UpdateMilestoneRequest }) =>
      apiFetch(`/goal/milestones/${id}`, { method: 'PATCH', body, schema: milestoneSchema }),
    onSuccess: invalidate,
  });
}

export function useDeleteMilestone() {
  const invalidate = useInvalidateGoal();
  return useMutation({
    mutationFn: (id: string) => apiFetch(`/goal/milestones/${id}`, { method: 'DELETE' }),
    onSuccess: invalidate,
  });
}
