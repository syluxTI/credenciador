import { Test } from '@nestjs/testing';
import { ExpressAdapter, type NestExpressApplication } from '@nestjs/platform-express';
import type { Server } from 'node:http';
import { AppModule } from '../../src/app.module.js';
import { configureApp } from '../../src/app.setup.js';
import { AppConfig } from '../../src/config/app-config.js';
import { type Env, loadEnv } from '../../src/config/env.js';
import { RealtimeService } from '../../src/core/realtime/realtime.service.js';
import { TicketTokenService } from '../../src/core/ticket-token.service.js';
import { PasswordService } from '../../src/infra/password/password.service.js';
import { PrismaService } from '../../src/infra/prisma/prisma.service.js';
import { type TestDatabase, createTestDatabase } from './db.js';

export interface TestApp {
  app: NestExpressApplication;
  /** Servidor HTTP para o supertest. */
  server: Server;
  prisma: PrismaService;
  config: AppConfig;
  passwords: PasswordService;
  tickets: TicketTokenService;
  realtime: RealtimeService;
  database: TestDatabase;
  close(): Promise<void>;
}

export type EnvOverrides = Partial<Record<keyof Env, string>>;

/** Origem usada pelos testes como APP_URL. */
export const TEST_APP_URL = 'http://app.test';

/**
 * Sobe o AppModule REAL (mesma configuração HTTP de main.ts) contra um banco PostgreSQL exclusivo do arquivo de
 * teste, com limites folgados. `env` sobrescreve variáveis (ex.: janelas de sessão curtas).
 */
export async function createTestApp(env: EnvOverrides = {}): Promise<TestApp> {
  const database = await createTestDatabase();
  const config = new AppConfig(
    loadEnv({
      APP_ENV: 'local',
      NODE_ENV: 'test',
      DATABASE_URL: database.url,
      DATABASE_POOL_MAX: '5',
      APP_URL: TEST_APP_URL,
      LOG_LEVEL: 'silent',
      TRUST_PROXY: '1',
      THROTTLE_ANON_PER_MINUTE: '100000',
      THROTTLE_USER_PER_MINUTE: '100000',
      THROTTLE_IP_CEILING_PER_MINUTE: '1000000',
      ...env,
    }),
  );
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(AppConfig)
    .useValue(config)
    .compile();
  const app = moduleRef.createNestApplication<NestExpressApplication>(new ExpressAdapter());
  configureApp(app);
  await app.init();

  return {
    app,
    server: app.getHttpServer(),
    prisma: app.get(PrismaService),
    config,
    passwords: app.get(PasswordService),
    tickets: app.get(TicketTokenService),
    realtime: app.get(RealtimeService),
    database,
    async close() {
      await app.close();
      await database.drop();
    },
  };
}
