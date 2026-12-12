import Anthropic from '@anthropic-ai/sdk';
import { Injectable } from '@nestjs/common';
import { AppConfig } from '../../config/app-config.js';

export interface AssistantLlmRequest {
  model: string;
  /** Instruções fixas (estáveis). */
  instructions: string;
  /** Base de conhecimento + cardápio + cronograma: bloco com cache do prompt. */
  context: string;
  messages: Array<{ role: 'user' | 'assistant'; content: string }>;
}

export interface AssistantLlmResult {
  text: string;
  refused: boolean;
  inputTokens: number | null;
  outputTokens: number | null;
}

/** Falha da chamada ao modelo (sem detalhes sensíveis). */
export class AssistantLlmError extends Error {}

/**
 * Fronteira com o Claude (SDK oficial). Existe para o teste trocar `complete` por um simulado.
 * A chave só existe no servidor; nada do conteúdo vai para log.
 */
@Injectable()
export class AssistantLlm {
  private client: Anthropic | null = null;

  constructor(private readonly config: AppConfig) {}

  get configured(): boolean {
    return Boolean(this.config.env.ANTHROPIC_API_KEY);
  }

  async complete(request: AssistantLlmRequest): Promise<AssistantLlmResult> {
    const apiKey = this.config.env.ANTHROPIC_API_KEY;
    if (!apiKey) throw new AssistantLlmError('sem chave');
    this.client ??= new Anthropic({ apiKey, maxRetries: 1, timeout: 45_000 });
    try {
      const response = await this.client.messages.create({
        model: request.model,
        // Nos modelos atuais o raciocínio conta no max_tokens: folga para não cortar a resposta.
        max_tokens: 4096,
        // Perguntas e respostas curtas sobre o evento: esforço baixo (mais rápido e barato).
        output_config: { effort: 'low' },
        system: [
          { type: 'text', text: request.instructions },
          { type: 'text', text: request.context, cache_control: { type: 'ephemeral' } },
        ],
        messages: request.messages,
      });
      const text = response.content
        .flatMap((block) => (block.type === 'text' ? [block.text] : []))
        .join('\n')
        .trim();
      return {
        text,
        refused: response.stop_reason === 'refusal',
        inputTokens: response.usage.input_tokens,
        outputTokens: response.usage.output_tokens,
      };
    } catch (error) {
      if (error instanceof Anthropic.APIError) throw new AssistantLlmError(`status ${String(error.status)}`);
      throw new AssistantLlmError('falha');
    }
  }
}
