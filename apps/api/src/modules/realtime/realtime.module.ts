import { Module } from '@nestjs/common';
import { RealtimeController } from './realtime.controller.js';

/** Endpoint SSE. O serviço (RealtimeService) vive no CoreModule, global. */
@Module({ controllers: [RealtimeController] })
export class RealtimeModule {}
