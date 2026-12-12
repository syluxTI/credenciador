import { Global, Module } from '@nestjs/common';
import { type Env, loadEnv } from './env.js';

/** Configuração validada, injetável. Nos testes é substituída com `overrideProvider(AppConfig)`. */
export class AppConfig {
  constructor(readonly env: Env) {}

  get isProduction(): boolean {
    return this.env.APP_ENV === 'production';
  }

  /** Nome do cookie de sessão: o prefixo __Host- exige Secure + Path=/ + sem Domain. */
  get sessionCookieName(): string {
    return this.env.COOKIE_SECURE ? '__Host-crd_session' : 'crd_session';
  }

  /** Origem (esquema + host) da PWA, para comparar com o cabeçalho Origin. */
  get appOrigin(): string {
    return new URL(this.env.APP_URL).origin;
  }
}

@Global()
@Module({
  providers: [{ provide: AppConfig, useFactory: () => new AppConfig(loadEnv()) }],
  exports: [AppConfig],
})
export class AppConfigModule {}
