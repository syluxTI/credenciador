import { type CliContext, createCliContext } from '../../context.js';
import { loadEnv } from '../../../config/env.js';

export const MIN_PASSWORD_LENGTH = 12;

/**
 * Contexto MÍNIMO da CLI de dados de teste: só DATABASE_URL (+ QR_TOKEN_SECRET no seed, para as credenciais
 * digitais baterem com as da API). O restante da configuração da API não é exigido: o env é validado como
 * `APP_ENV=local` (sem as regras de produção sobre cookie/URL), mas a CLI roda contra o banco informado.
 */
export function buildTestDataContext(
  source: Record<string, string | undefined>,
  options: { needsQrSecret: boolean },
): CliContext {
  if (options.needsQrSecret && !source['QR_TOKEN_SECRET']) {
    throw new Error('QR_TOKEN_SECRET é obrigatório (as credenciais digitais precisam bater com as da API).');
  }
  const pick = (name: string): string | undefined => source[name] || undefined;
  return createCliContext(
    loadEnv({
      APP_ENV: 'local',
      NODE_ENV: source['NODE_ENV'] ?? 'production',
      LOG_LEVEL: 'silent',
      DATABASE_URL: source['DATABASE_URL'],
      DATABASE_POOL_MAX: '3',
      ...(pick('APP_SECRET') ? { APP_SECRET: source['APP_SECRET'] } : {}),
      ...(pick('QR_TOKEN_SECRET') ? { QR_TOKEN_SECRET: source['QR_TOKEN_SECRET'] } : {}),
    }),
  );
}
