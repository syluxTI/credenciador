import type { INestApplication } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { CSRF_HEADER } from '@credenciador/shared';
import type { RequestHandler } from 'express';
import { cleanupOpenApiDoc } from 'nestjs-zod';
import type { AppConfig } from '../config/app-config.js';

export const DOCS_PATH = 'api/docs';

/** Swagger em /api/docs (só com SWAGGER_ENABLED). Gerado dos mesmos schemas Zod do contrato. */
export function setupSwagger(app: INestApplication, config: AppConfig, version: string): void {
  if (!config.env.SWAGGER_ENABLED) return;
  const document = new DocumentBuilder()
    .setTitle(`${config.env.APP_NAME} API`)
    .setDescription(
      'Contrato em packages/shared. Autenticação por cookie de sessão + cabeçalho X-CSRF-Token.',
    )
    .setVersion(version)
    .addCookieAuth(config.sessionCookieName)
    .addApiKey({ type: 'apiKey', in: 'header', name: CSRF_HEADER }, 'csrf')
    .build();
  // Fábrica: o documento só é gerado no primeiro acesso. cleanupOpenApiDoc é obrigatório com nestjs-zod.
  SwaggerModule.setup(DOCS_PATH, app, () => cleanupOpenApiDoc(SwaggerModule.createDocument(app, document)), {
    jsonDocumentUrl: `${DOCS_PATH}-json`,
  });
}

/** A UI do Swagger usa scripts inline: relaxa a CSP somente em /api/docs. */
export const docsCspRelaxer: RequestHandler = (req, res, next) => {
  if (req.path.startsWith(`/${DOCS_PATH}`)) {
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:",
    );
  }
  next();
};
