import { Module } from '@nestjs/common';
import { DoorController } from './door.controller.js';
import { DoorQueryService } from './door-query.service.js';
import { ValidationEngine } from './validation-engine.service.js';

/**
 * Operação da porta: POST /tickets/validate (motor de validação), GET /customers/search,
 * GET /validations.
 */
@Module({ controllers: [DoorController], providers: [ValidationEngine, DoorQueryService] })
export class DoorModule {}
