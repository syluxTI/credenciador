import { Module } from '@nestjs/common';
import { ScheduleController } from './schedule.controller.js';
import { ScheduleService } from './schedule.service.js';

/** Cronograma (F16): /schedule*. Exporta o texto do cronograma para a Atena. */
@Module({ controllers: [ScheduleController], providers: [ScheduleService], exports: [ScheduleService] })
export class ScheduleModule {}
