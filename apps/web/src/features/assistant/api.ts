import {
  askAssistantResponseSchema,
  assistantKnowledgeSchema,
  assistantStateSchema,
  type AskAssistantResponse,
} from '@credenciador/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '@/lib/api';

export const assistantKeys = {
  all: ['assistant'] as const,
  state: () => ['assistant', 'state'] as const,
  knowledge: () => ['assistant', 'knowledge'] as const,
};

export function useAssistantState() {
  return useQuery({
    queryKey: assistantKeys.state(),
    queryFn: ({ signal }) => apiFetch('/atena', { schema: assistantStateSchema, signal }),
  });
}

export function useAsk() {
  const client = useQueryClient();
  return useMutation<AskAssistantResponse, Error, string>({
    mutationFn: (question) =>
      apiFetch('/atena/messages', { method: 'POST', body: { question }, schema: askAssistantResponseSchema }),
    onSettled: () => client.invalidateQueries({ queryKey: assistantKeys.state() }),
  });
}

export function useClearHistory() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: () => apiFetch('/atena/messages', { method: 'DELETE' }),
    onSuccess: () => client.invalidateQueries({ queryKey: assistantKeys.state() }),
  });
}

export function useKnowledge() {
  return useQuery({
    queryKey: assistantKeys.knowledge(),
    queryFn: ({ signal }) => apiFetch('/atena/knowledge', { schema: assistantKnowledgeSchema, signal }),
  });
}

export function useSaveKnowledge() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (content: string) =>
      apiFetch('/atena/knowledge', { method: 'PUT', body: { content }, schema: assistantKnowledgeSchema }),
    onSuccess: (data) => {
      client.setQueryData(assistantKeys.knowledge(), data);
      void client.invalidateQueries({ queryKey: assistantKeys.state() });
    },
  });
}
