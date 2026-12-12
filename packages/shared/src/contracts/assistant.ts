import { z } from 'zod';
import { assistantRoleSchema } from '../enums.js';
import { isoDateTimeSchema } from '../fields.js';

/**
 * ATENA (F17, doc 08 do Mirante) — tela Atena.dc.html; base editada em /painel/evento (aba Atena).
 *
 *   GET    /atena              ALL_STAFF → AssistantState
 *   POST   /atena/messages     ALL_STAFF AskAssistantRequest → AskAssistantResponse   (limite: 20 a cada 10 min por pessoa)
 *   DELETE /atena/messages     ALL_STAFF → 204 (limpa o MEU histórico)
 *   GET    /atena/knowledge    ADMIN → AssistantKnowledge
 *   PUT    /atena/knowledge    ADMIN UpdateAssistantKnowledgeRequest → AssistantKnowledge (auditoria assistant.knowledge_updated)
 *
 * Servidor: SDK oficial @anthropic-ai/sdk; ANTHROPIC_API_KEY só no servidor; modelo em ATENA_MODEL. System = instruções
 * fixas (doc 08) + BASE DE CONHECIMENTO (do BANCO, assistant_knowledge) + CARDÁPIO + CRONOGRAMA (do banco), com
 * cache_control; dados ao vivo (meta, próximo marco, minhas vendas, hora, item "agora") vão na mensagem do usuário.
 * Histórico curto: últimas ASSISTANT_HISTORY_TURNS trocas da pessoa. Sem chave ou sem base → available=false e
 * POST responde 503 ASSISTANT_UNAVAILABLE ("Atena indisponível", amigável). Recusa do modelo → resposta padrão.
 * Nunca registrar pergunta/resposta em log (só no banco da própria pessoa). A base NUNCA vai para o repositório.
 */

export const ASSISTANT_HISTORY_TURNS = 6;
export const ASSISTANT_QUESTION_MAX = 1000;
export const ASSISTANT_KNOWLEDGE_MAX = 100_000;

/** Atalhos da tela (sugestões rápidas). */
export const ASSISTANT_SUGGESTIONS = [
  'Qual a condição do Vanguard à vista?',
  'O cliente já pagou, como registro?',
  'Onde fica o caixa?',
  'Horário do pitch',
] as const;

export const assistantMessageSchema = z.object({
  id: z.uuid(),
  role: assistantRoleSchema,
  content: z.string(),
  createdAt: isoDateTimeSchema,
});
export type AssistantMessage = z.infer<typeof assistantMessageSchema>;

export const assistantStateSchema = z.object({
  available: z.boolean(),
  /** Mensagem amigável quando indisponível. */
  unavailableMessage: z.string().nullable(),
  messages: z.array(assistantMessageSchema),
  suggestions: z.array(z.string()),
});
export type AssistantState = z.infer<typeof assistantStateSchema>;

export const askAssistantRequestSchema = z.object({
  question: z
    .string({ error: 'Escreva sua pergunta' })
    .trim()
    .min(2, 'Escreva sua pergunta')
    .max(ASSISTANT_QUESTION_MAX, 'Pergunta muito longa'),
});
export type AskAssistantRequest = z.infer<typeof askAssistantRequestSchema>;

export const askAssistantResponseSchema = z.object({
  question: assistantMessageSchema,
  answer: assistantMessageSchema,
});
export type AskAssistantResponse = z.infer<typeof askAssistantResponseSchema>;

export const assistantKnowledgeSchema = z.object({
  content: z.string(),
  characterCount: z.number().int(),
  updatedAt: isoDateTimeSchema.nullable(),
  updatedBy: z.object({ id: z.uuid(), displayName: z.string() }).nullable(),
  /** Situação da integração (sem expor a chave). */
  apiKeyConfigured: z.boolean(),
  model: z.string(),
});
export type AssistantKnowledge = z.infer<typeof assistantKnowledgeSchema>;

export const updateAssistantKnowledgeRequestSchema = z.object({
  content: z.string().max(ASSISTANT_KNOWLEDGE_MAX, 'Base muito longa'),
});
export type UpdateAssistantKnowledgeRequest = z.infer<typeof updateAssistantKnowledgeRequestSchema>;
