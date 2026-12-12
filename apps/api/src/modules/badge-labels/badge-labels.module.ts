import { Module } from '@nestjs/common';
import { BadgeLabelsController } from './badge-labels.controller.js';
import { BadgeLabelsService } from './badge-labels.service.js';
import { PrintJobsService } from './print-jobs.service.js';

/** Etiqueta do crachá (Brother QL-800): dados, registro de impressão e lote (/badge-labels/*). */
@Module({ controllers: [BadgeLabelsController], providers: [BadgeLabelsService, PrintJobsService] })
export class BadgeLabelsModule {}
