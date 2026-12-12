import {
  messageTemplateListResponseSchema,
  messageTemplateSchema,
  whatsappComposeSchema,
  whatsappContactCreatedSchema,
  type CreateMessageTemplateInput,
  type UpdateMessageTemplateRequest,
} from '@credenciador/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '@/lib/api';

/** A prévia fica sob a raiz 'participants': pedido:atualizado e checkin:novo a atualizam em tempo real. */
export const whatsappKeys = {
  compose: (customerId: string, orderId: string | null) => ['participants', 'whatsapp', customerId, orderId] as const,
  templates: (includeInactive: boolean) => ['message-templates', includeInactive] as const,
  templatesAll: ['message-templates'] as const,
};

export function useWhatsappCompose(customerId: string, orderId: string | null) {
  return useQuery({
    queryKey: whatsappKeys.compose(customerId, orderId),
    queryFn: ({ signal }) =>
      apiFetch(`/participants/${customerId}/whatsapp`, {
        query: orderId ? { orderId } : {},
        schema: whatsappComposeSchema,
        signal,
      }),
  });
}

/** Cada toque em "Abrir no WhatsApp" registra o contato (quem, para quem, qual modelo). */
export function registerWhatsappContact(input: { customerId: string; templateId: string | null; orderId: string | null }) {
  // No app instalado (Android) o WhatsApp abre na própria janela: o registro não pode cair com a navegação.
  return apiFetch('/whatsapp-contacts', { method: 'POST', body: input, schema: whatsappContactCreatedSchema, keepalive: true });
}

export function useMessageTemplates(includeInactive: boolean) {
  return useQuery({
    queryKey: whatsappKeys.templates(includeInactive),
    queryFn: ({ signal }) =>
      apiFetch('/message-templates', {
        query: includeInactive ? { includeInactive: true } : {},
        schema: messageTemplateListResponseSchema,
        signal,
      }),
  });
}

export function useCreateTemplate() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: CreateMessageTemplateInput) =>
      apiFetch('/message-templates', { method: 'POST', body, schema: messageTemplateSchema }),
    onSuccess: () => void client.invalidateQueries({ queryKey: whatsappKeys.templatesAll }),
  });
}

export function useUpdateTemplate(id: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: UpdateMessageTemplateRequest) =>
      apiFetch(`/message-templates/${id}`, { method: 'PATCH', body, schema: messageTemplateSchema }),
    onSuccess: () => void client.invalidateQueries({ queryKey: whatsappKeys.templatesAll }),
  });
}
