import { Module } from '@nestjs/common';
import { EventsModule } from '../events/events.module.js';
import { OrdersModule } from '../orders/orders.module.js';
import { ContractsController, OrderContractDataController } from './contracts.controller.js';
import { ContractsService } from './contracts.service.js';

/** Dados de contrato (/contracts e /orders/:id/contract-data*): consulta, revelação auditada de documentos. */
@Module({
  imports: [EventsModule, OrdersModule],
  controllers: [ContractsController, OrderContractDataController],
  providers: [ContractsService],
})
export class ContractsModule {}
