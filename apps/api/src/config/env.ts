import { existsSync } from 'node:fs';
import path from 'node:path';
import { z } from 'zod';

/**
 * Variáveis de ambiente da API, validadas por Zod no boot (docs/01 §6).
 * Defaults seguros para o ambiente LOCAL; com APP_ENV=production as regras duras de `superRefine` valem
 * (segredos fortes e diferentes dos exemplos, cookie seguro, APP_URL https).
 */

/** Variável vazia (`FOO=`) conta como ausente. */
const blankAsUndefined = (value: unknown): unknown =>
  typeof value === 'string' && value.trim() === '' ? undefined : value;

const optional = <T extends z.ZodType>(schema: T) => z.preprocess(blankAsUndefined, schema.optional());

/** "true"/"false" (e 1/0). Qualquer outro valor é erro — nada de "talvez". */
const boolean = (fallback: boolean) =>
  z.preprocess((value) => {
    const text = blankAsUndefined(value);
    if (typeof text !== 'string') return text;
    const normalized = text.trim().toLowerCase();
    if (['true', '1', 'yes'].includes(normalized)) return true;
    if (['false', '0', 'no'].includes(normalized)) return false;
    return text;
  }, z.boolean().default(fallback));

const int = (fallback: number, min = 0, max = Number.MAX_SAFE_INTEGER) =>
  z.preprocess(blankAsUndefined, z.coerce.number().int().min(min).max(max).default(fallback));

const text = (fallback: string) => z.preprocess(blankAsUndefined, z.string().trim().min(1).default(fallback));

/** Valores de exemplo/desenvolvimento: NUNCA aceitos em produção. */
export const DEV_APP_SECRET = 'dev-only-app-secret-nao-usar-em-producao-0123456789';
export const DEV_QR_TOKEN_SECRET = 'dev-only-qr-token-secret-nao-usar-em-producao-0123456789';
export const EXAMPLE_SECRETS: readonly string[] = [
  DEV_APP_SECRET,
  DEV_QR_TOKEN_SECRET,
  'troque-por-um-segredo-aleatorio-com-pelo-menos-32-caracteres',
  'changeme',
];
export const DEV_ADMIN_PASSWORD_EXAMPLES: readonly string[] = ['Admin@123456', 'troque-esta-senha-agora'];

const MIN_SECRET_LENGTH = 32;

export const envSchema = z
  .object({
    APP_ENV: z.enum(['local', 'production']).default('local'),
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: int(3333, 1, 65535),
    /** '::' = todas as interfaces (IPv6 e, em Linux dual-stack, IPv4). */
    HOST: text('::'),
    DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/, error: 'DATABASE_URL inválida' }),
    DATABASE_POOL_MAX: int(10, 1, 100),
    /** Origem pública da PWA: checagem de Origin (CSRF). Sem barra final. */
    APP_URL: z
      .url({ protocol: /^https?$/, error: 'APP_URL inválida' })
      .default('http://127.0.0.1:5173')
      .transform((value) => value.replace(/\/+$/, '')),
    /** Número de proxies confiáveis à frente da API (Railway/Caddy = 1). 0 = nenhum. */
    TRUST_PROXY: int(0, 0, 10),
    APP_SECRET: text(DEV_APP_SECRET),
    QR_TOKEN_SECRET: text(DEV_QR_TOKEN_SECRET),
    COOKIE_SECURE: boolean(false),
    /** Só desenvolvimento: origens extras com credenciais (separadas por vírgula). Ignorado em produção. */
    CORS_ORIGINS: optional(z.string()),

    // Sessão
    SESSION_STAFF_IDLE_HOURS: int(12, 1, 24 * 30),
    SESSION_STAFF_ABSOLUTE_HOURS: int(72, 1, 24 * 90),

    // Limites (docs/05 §2)
    THROTTLE_ANON_PER_MINUTE: int(300, 1),
    THROTTLE_USER_PER_MINUTE: int(900, 1),
    /** Teto por IP (todas as sessões somadas): evita escapar do limite com cookies inventados. */
    THROTTLE_IP_CEILING_PER_MINUTE: int(6000, 1),
    LOGIN_MAX_FAILURES: int(5, 1),
    LOGIN_WINDOW_MINUTES: int(15, 1),
    LOGIN_BLOCK_MINUTES: int(15, 1),
    /** Falhas por identificador (todos os IPs somados): limite alto, só contém ataque distribuído (docs/04 §8.8). */
    LOGIN_GLOBAL_MAX_FAILURES: int(50, 1),
    /** Falhas por IP (só falhas contam; alto para NAT de evento). */
    LOGIN_IP_MAX_FAILURES: int(1000, 1),
    LOGIN_IP_BLOCK_MINUTES: int(5, 1),
    /** Convite: inspect/accept por IP e por token (por hora). */
    INVITE_IP_MAX_PER_HOUR: int(20, 1),
    INVITE_TOKEN_MAX_PER_HOUR: int(10, 1),
    VALIDATION_MAX_PER_MINUTE: int(240, 1),
    IMPORT_UPLOADS_MAX_PER_HOUR: int(20, 1),
    IMPORT_MAX_FILE_BYTES: int(10 * 1024 * 1024, 1),
    IMPORT_MAX_ROWS: int(50_000, 1),

    // Administrador e evento iniciais (CLI bootstrap)
    ADMIN_EMAIL: optional(z.string().trim().toLowerCase().pipe(z.email())),
    /** Opcionais: o admin do bootstrap também pode entrar por CPF ou WhatsApp (o e-mail continua valendo). */
    ADMIN_CPF: optional(z.string().trim().min(11).max(14)),
    ADMIN_WHATSAPP: optional(z.string().trim().min(10).max(20)),
    ADMIN_NAME: optional(z.string().trim().min(2).max(160)),
    ADMIN_INITIAL_PASSWORD: optional(z.string().min(8).max(128)),
    EVENT_NAME: optional(z.string().trim().min(2).max(160)),
    EVENT_SLUG: optional(
      z
        .string()
        .trim()
        .toLowerCase()
        .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'EVENT_SLUG deve ser minúsculo com hífens')
        .max(80),
    ),
    EVENT_TIMEZONE: text('America/Sao_Paulo'),

    // Demonstração (só local)
    SEED_DEMO: boolean(false),
    SEED_DEMO_PASSWORD: text('Demo@12345'),

    // Textos exibidos na PWA
    APP_NAME: text('Mirante'),
    SUPPORT_CONTACT: optional(z.string().trim().max(200)),

    // Web Push (sem as chaves o envio fica desligado, sem erro)
    VAPID_PUBLIC_KEY: optional(z.string().trim().min(20).max(200)),
    VAPID_PRIVATE_KEY: optional(z.string().trim().min(20).max(200)),
    VAPID_SUBJECT: optional(z.string().trim().min(8).max(200)),

    // WhatsApp (uazapi): fallback da conexão salva pela tela; pausa aleatória entre mensagens do lote
    UAZAPI_URL: optional(z.string().trim().max(300)),
    UAZAPI_TOKEN: optional(z.string().trim().max(300)),
    WHATSAPP_SEND_INTERVAL_MIN_MS: int(5000, 0),
    WHATSAPP_SEND_INTERVAL_MAX_MS: int(12000, 0),

    // Atena (sem chave: "Atena indisponível")
    ANTHROPIC_API_KEY: optional(z.string().trim().min(10).max(300)),
    ATENA_MODEL: text('claude-sonnet-5-5'),

    /** Tamanho máximo de arquivo guardado (padrão e teto: 5 MiB, igual ao contrato; só pode diminuir). */
    FILE_MAX_BYTES: int(5 * 1024 * 1024, 1024, 5 * 1024 * 1024),

    // Diagnóstico
    SWAGGER_ENABLED: boolean(false),
    LOG_LEVEL: z.preprocess(
      blankAsUndefined,
      z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
    ),
    JSON_BODY_LIMIT: z.preprocess(
      blankAsUndefined,
      z
        .string()
        .regex(/^\d+(b|kb|mb)$/i)
        .default('100kb'),
    ),

    // Retenção (docs/05 §9)
    RETENTION_EXPIRED_DAYS: int(7, 0),
    RETENTION_IMPORT_ROWS_DAYS: int(90, 0),
    RETENTION_AUDIT_DAYS: int(365, 30),
    /** Desligado por padrão: eliminação/anonimização após o evento é decisão da controladora. */
    RETENTION_AFTER_EVENT_DAYS: optional(z.coerce.number().int().min(1)),
  })
  .superRefine((env, ctx) => {
    const fail = (path: string, message: string): void => {
      ctx.addIssue({ code: 'custom', path: [path], message });
    };
    if (env.SESSION_STAFF_ABSOLUTE_HOURS < env.SESSION_STAFF_IDLE_HOURS) {
      fail('SESSION_STAFF_ABSOLUTE_HOURS', 'deve ser maior ou igual à inatividade da equipe');
    }

    if (env.APP_ENV !== 'production') return;

    for (const name of ['APP_SECRET', 'QR_TOKEN_SECRET'] as const) {
      const value = env[name];
      if (value.length < MIN_SECRET_LENGTH)
        fail(name, `em produção precisa ter ao menos ${MIN_SECRET_LENGTH} caracteres`);
      else if (EXAMPLE_SECRETS.includes(value))
        fail(name, 'em produção não pode ser o valor de exemplo/desenvolvimento');
    }
    if (env.APP_SECRET === env.QR_TOKEN_SECRET)
      fail('QR_TOKEN_SECRET', 'em produção deve ser diferente de APP_SECRET');
    if (!env.COOKIE_SECURE) fail('COOKIE_SECURE', 'em produção deve ser true (HTTPS)');
    if (!env.APP_URL.startsWith('https://')) fail('APP_URL', 'em produção deve usar https');
    if (env.SEED_DEMO) fail('SEED_DEMO', 'dados de demonstração são proibidos em produção');
    if (env.ADMIN_INITIAL_PASSWORD && DEV_ADMIN_PASSWORD_EXAMPLES.includes(env.ADMIN_INITIAL_PASSWORD)) {
      fail('ADMIN_INITIAL_PASSWORD', 'em produção não pode ser o valor de exemplo');
    }
  });

export type Env = z.infer<typeof envSchema>;

export class EnvValidationError extends Error {
  constructor(readonly issues: string[]) {
    super(`Configuração inválida:\n - ${issues.join('\n - ')}`);
    this.name = 'EnvValidationError';
  }
}

/** Valida um objeto de ambiente (process.env ou um recorte nos testes). */
export function loadEnv(source: Record<string, string | undefined> = process.env): Env {
  const result = envSchema.safeParse(source);
  if (!result.success) {
    throw new EnvValidationError(
      result.error.issues.map((issue) => `${issue.path.join('.') || '(raiz)'}: ${issue.message}`),
    );
  }
  return result.data;
}

/**
 * Carrega apps/api/.env no ambiente do processo (sem sobrescrever o que já existe).
 * Só em desenvolvimento: produção e testes recebem tudo pelo ambiente.
 */
export function loadEnvFile(directory: string = process.cwd()): void {
  if (process.env['NODE_ENV'] === 'production' || process.env['NODE_ENV'] === 'test') return;
  const file = path.join(directory, '.env');
  if (existsSync(file)) process.loadEnvFile(file);
}
