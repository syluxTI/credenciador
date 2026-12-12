import { NestFactory } from '@nestjs/core';
import { ExpressAdapter, type NestExpressApplication } from '@nestjs/platform-express';
import { Logger } from 'nestjs-pino';
import { AppModule } from './app.module.js';
import { configureApp } from './app.setup.js';
import { AppConfig } from './config/app-config.js';
import { loadEnvFile } from './config/env.js';

loadEnvFile();

// ExpressAdapter explícito: no Nest 13 o adaptador padrão passa a ser o NodeAdapter.
const app = await NestFactory.create<NestExpressApplication>(AppModule, new ExpressAdapter(), {
  bufferLogs: true, // segura os logs do boot até o logger (pino) estar pronto
});
configureApp(app);

const { env } = app.get(AppConfig);
// '::' = todas as interfaces IPv6 e, em Linux dual-stack, também IPv4.
await app.listen(env.PORT, env.HOST);
app.get(Logger).log(`API no ar em ${env.HOST}:${env.PORT} (${env.APP_ENV})`, 'Bootstrap');
