import { Module } from '@nestjs/common';
import { PushController } from './push.controller.js';

/** Rotas do Web Push. O serviço (PushService) vive em infra/push, global. */
@Module({ controllers: [PushController] })
export class PushModule {}
