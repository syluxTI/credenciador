import { z } from 'zod';
import { isValidCpf } from './document.js';
import { normalizeWhatsapp } from './phone.js';
import { onlyDigits } from './text.js';

/** Blocos de validação reutilizados pelos contratos (mensagens em pt-BR, exibidas nos formulários). */

export const idSchema = z.uuid({ error: 'Identificador inválido' });

/** Data/hora ISO 8601 em UTC ("2026-11-16T17:00:00.000Z") — formato de TODAS as datas da API. */
export const isoDateTimeSchema = z.iso.datetime({ error: 'Data inválida' });

/** Data/hora recebida em filtros: aceita também deslocamento de fuso. */
export const isoDateTimeInputSchema = z.iso.datetime({ offset: true, error: 'Data inválida' });

export const emailSchema = z
  .string({ error: 'Informe o e-mail' })
  .trim()
  .toLowerCase()
  .min(1, 'Informe o e-mail')
  .max(254, 'E-mail inválido')
  .pipe(z.email({ error: 'E-mail inválido' }));

export const personNameSchema = z
  .string({ error: 'Informe o nome' })
  .trim()
  .min(2, 'Informe o nome completo')
  .max(160, 'Nome muito longo');

/**
 * Telefone opcional: aceita qualquer máscara, guarda só dígitos (com DDD; DDI opcional).
 * String vazia vira null.
 */
export const phoneInputSchema = z
  .string()
  .trim()
  .max(32, 'Telefone inválido')
  .transform((value) => value.replace(/\D/g, ''))
  .refine((value) => value === '' || (value.length >= 10 && value.length <= 13), {
    error: 'Telefone inválido (inclua o DDD)',
  })
  .transform((value) => (value === '' ? null : value));

/** CPF da equipe (aceita máscara; guarda só os 11 dígitos; dígitos verificadores conferidos). */
export const cpfSchema = z
  .string({ error: 'Informe o CPF' })
  .trim()
  .transform((value) => onlyDigits(value))
  .refine((value) => isValidCpf(value), { error: 'CPF inválido' });

/** WhatsApp obrigatório: aceita qualquer máscara; guarda "55" + DDD + número (normalizeWhatsapp). */
export const whatsappSchema = z
  .string({ error: 'Informe o WhatsApp' })
  .trim()
  .max(32, 'WhatsApp inválido')
  .transform((value, ctx) => {
    const normalized = normalizeWhatsapp(value);
    if (!normalized) {
      ctx.addIssue({ code: 'custom', message: 'WhatsApp inválido (inclua o DDD)' });
      return z.NEVER;
    }
    return normalized;
  });

/** Nome de exibição (tag, ranking, telão). */
export const displayNameSchema = z
  .string({ error: 'Informe o nome de exibição' })
  .trim()
  .min(2, 'Nome de exibição muito curto')
  .max(40, 'Nome de exibição muito longo');

/** Texto livre opcional: string vazia vira null. */
export const optionalTextSchema = (max: number) =>
  z
    .string()
    .trim()
    .max(max, 'Texto muito longo')
    .transform((value) => (value === '' ? null : value))
    .nullable();

/** Motivo obrigatório (troca de tag, cancelamento, desconto). */
export const reasonSchema = (max = 300) =>
  z.string({ error: 'Informe o motivo' }).trim().min(3, 'Informe o motivo').max(max, 'Motivo muito longo');

/** Valor em centavos (inteiro, não negativo). Limite do Int do banco. */
export const centsSchema = z.number().int('Valor inválido').min(0, 'Valor inválido').max(2_000_000_000, 'Valor muito alto');
export const positiveCentsSchema = centsSchema.refine((value) => value > 0, { error: 'Informe um valor maior que zero' });

/** Data sem hora "AAAA-MM-DD" (dias do evento, cronograma, janela da meta). */
export const dateOnlySchema = z.iso.date({ error: 'Data inválida' });

/** Horário "HH:MM" (cronograma). */
export const timeOfDaySchema = z.string().regex(/^([01][0-9]|2[0-3]):[0-5][0-9]$/, 'Horário inválido (use HH:MM)');

/** Chave de idempotência gerada pelo aparelho (leitura de QR, pagamento da fila offline). */
export const clientRequestIdSchema = z.uuid({ error: 'Identificador da requisição inválido' });

export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_MAX_LENGTH = 128;

/** Senha nova (a política completa — senhas comuns, dados pessoais — é reforçada no backend). */
export const newPasswordSchema = z
  .string({ error: 'Crie uma senha' })
  .min(PASSWORD_MIN_LENGTH, `A senha deve ter pelo menos ${PASSWORD_MIN_LENGTH} caracteres`)
  .max(PASSWORD_MAX_LENGTH, `A senha deve ter no máximo ${PASSWORD_MAX_LENGTH} caracteres`);

/** Senha informada no login/confirmação (sem regra de tamanho mínimo para não vazar política). */
export const currentPasswordSchema = z
  .string({ error: 'Informe sua senha' })
  .min(1, 'Informe sua senha')
  .max(PASSWORD_MAX_LENGTH, 'Senha inválida');

/** Booleano vindo de query string ("true" | "false"). */
export const queryBooleanSchema = z.enum(['true', 'false']).transform((value) => value === 'true');

/** Termo de busca livre vindo de query string; vazio vira undefined. */
export const searchTermSchema = z
  .string()
  .trim()
  .max(120, 'Busca muito longa')
  .transform((value) => (value === '' ? undefined : value))
  .optional();

/**
 * Estimativa simples e barata de força de senha para o medidor visual (0 = muito fraca … 4 = forte).
 * É só orientação de interface: quem decide se a senha é aceita é o backend.
 */
export function estimatePasswordStrength(password: string): 0 | 1 | 2 | 3 | 4 {
  if (password.length < PASSWORD_MIN_LENGTH) return 0;
  let classes = 0;
  if (/[a-z]/.test(password)) classes++;
  if (/[A-Z]/.test(password)) classes++;
  if (/\d/.test(password)) classes++;
  if (/[^A-Za-z0-9]/.test(password)) classes++;
  const repeated = /^(.)\1+$/.test(password);
  const sequential = /^(?:0123456789|1234567890|abcdefghij|qwertyuiop)/i.test(password);
  if (repeated || sequential) return 1;
  let score = 1;
  if (password.length >= 10) score++;
  if (password.length >= 14) score++;
  if (classes >= 3) score++;
  if (classes <= 1 && score > 2) score = 2;
  return Math.min(score, 4) as 0 | 1 | 2 | 3 | 4;
}

export const PASSWORD_STRENGTH_LABELS = ['Muito fraca', 'Fraca', 'Razoável', 'Boa', 'Forte'] as const;
