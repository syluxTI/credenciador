import { describe, expect, it } from 'vitest';
import { DEV_APP_SECRET, EnvValidationError, loadEnv } from './env.js';

const BASE = { DATABASE_URL: 'postgresql://u:p@localhost:5433/db' };
const STRONG_A = 'a'.repeat(16) + 'B'.repeat(16) + '1234';
const STRONG_B = 'z'.repeat(16) + 'Y'.repeat(16) + '9876';
const PRODUCTION = {
  ...BASE,
  APP_ENV: 'production',
  NODE_ENV: 'production',
  APP_SECRET: STRONG_A,
  QR_TOKEN_SECRET: STRONG_B,
  COOKIE_SECURE: 'true',
  APP_URL: 'https://credenciador.exemplo.com.br',
};

const issuesOf = (source: Record<string, string>): string[] => {
  try {
    loadEnv(source);
  } catch (error) {
    if (error instanceof EnvValidationError) return error.issues;
    throw error;
  }
  return [];
};

describe('env', () => {
  it('defaults seguros para o ambiente local', () => {
    const env = loadEnv(BASE);
    expect(env).toMatchObject({
      APP_ENV: 'local',
      PORT: 3333,
      HOST: '::',
      COOKIE_SECURE: false,
      SWAGGER_ENABLED: false,
      JSON_BODY_LIMIT: '100kb',
      TRUST_PROXY: 0,
      SESSION_STAFF_IDLE_HOURS: 12,
      SESSION_STAFF_ABSOLUTE_HOURS: 72,
      THROTTLE_ANON_PER_MINUTE: 300,
      THROTTLE_USER_PER_MINUTE: 900,
      LOGIN_MAX_FAILURES: 5,
      APP_NAME: 'Mirante',
      FILE_MAX_BYTES: 5242880,
      APP_URL: 'http://127.0.0.1:5173',
    });
    expect(env.RETENTION_AFTER_EVENT_DAYS).toBeUndefined();
  });

  it('converte tipos, trata variável vazia como ausente e remove a barra final da APP_URL', () => {
    const env = loadEnv({
      ...BASE,
      PORT: '4000',
      COOKIE_SECURE: 'true',
      ADMIN_CPF: '',
      APP_URL: 'https://x.com.br/',
      TRUST_PROXY: '1',
      SEED_DEMO: '1',
    });
    expect(env).toMatchObject({
      PORT: 4000,
      COOKIE_SECURE: true,
      TRUST_PROXY: 1,
      APP_URL: 'https://x.com.br',
      SEED_DEMO: true,
    });
    expect(env.ADMIN_CPF).toBeUndefined();
  });

  it('exige DATABASE_URL e valida valores', () => {
    expect(issuesOf({})).toEqual(expect.arrayContaining([expect.stringContaining('DATABASE_URL')]));
    expect(issuesOf({ ...BASE, PORT: '99999' }).join()).toContain('PORT');
    expect(issuesOf({ ...BASE, COOKIE_SECURE: 'talvez' }).join()).toContain('COOKIE_SECURE');
    expect(issuesOf({ ...BASE, FILE_MAX_BYTES: '10' }).join()).toContain('FILE_MAX_BYTES');
    expect(issuesOf({ ...BASE, SESSION_STAFF_IDLE_HOURS: '100' }).join()).toContain(
      'SESSION_STAFF_ABSOLUTE_HOURS',
    );
  });

  describe('APP_ENV=production: regras duras', () => {
    it('aceita uma configuração correta', () => {
      expect(issuesOf(PRODUCTION)).toEqual([]);
    });

    it('recusa segredos ausentes (padrão de desenvolvimento), curtos ou iguais aos exemplos', () => {
      const { APP_SECRET: _a, ...semAppSecret } = PRODUCTION;
      expect(issuesOf(semAppSecret).join()).toContain('APP_SECRET');
      expect(issuesOf({ ...PRODUCTION, APP_SECRET: 'curto' }).join()).toContain('APP_SECRET');
      expect(issuesOf({ ...PRODUCTION, QR_TOKEN_SECRET: 'x'.repeat(31) }).join()).toContain(
        'QR_TOKEN_SECRET',
      );
      expect(issuesOf({ ...PRODUCTION, APP_SECRET: DEV_APP_SECRET }).join()).toContain('valor de exemplo');
      expect(
        issuesOf({
          ...PRODUCTION,
          APP_SECRET: 'troque-por-um-segredo-aleatorio-com-pelo-menos-32-caracteres',
        }).join(),
      ).toContain('APP_SECRET');
      expect(issuesOf({ ...PRODUCTION, QR_TOKEN_SECRET: STRONG_A }).join()).toContain(
        'diferente de APP_SECRET',
      );
    });

    it('recusa cookie inseguro, APP_URL http, seed e senha de admin de exemplo', () => {
      expect(issuesOf({ ...PRODUCTION, COOKIE_SECURE: 'false' }).join()).toContain('COOKIE_SECURE');
      expect(issuesOf({ ...PRODUCTION, APP_URL: 'http://credenciador.exemplo.com.br' }).join()).toContain(
        'APP_URL',
      );
      expect(issuesOf({ ...PRODUCTION, SEED_DEMO: 'true' }).join()).toContain('SEED_DEMO');
      expect(issuesOf({ ...PRODUCTION, ADMIN_INITIAL_PASSWORD: 'Admin@123456' }).join()).toContain(
        'ADMIN_INITIAL_PASSWORD',
      );
    });
  });
});

describe('.env.example', () => {
  it('é válido como está (exemplo documentado e carregável)', async () => {
    const { readFileSync } = await import('node:fs');
    const { parseEnv } = await import('node:util');
    const example = parseEnv(readFileSync(new URL('../../.env.example', import.meta.url), 'utf8'));
    const env = loadEnv(example);
    expect(env.APP_ENV).toBe('local');
    expect(env.SEED_DEMO).toBe(false);
  });
});
