import { Module } from '@nestjs/common';
import { TicketsModule } from '../tickets/tickets.module.js';
import { OrdersModule } from '../orders/orders.module.js';
import { InvoiceExportService } from './invoice-export.service.js';
import { PaymentsController } from './payments.controller.js';
import { PaymentsService } from './payments.service.js';

/** Pagamentos (/orders/:id/payments, /payments*). Exporta a geração do CSV de NF para a fatia de relatórios. */
@Module({
  imports: [OrdersModule, TicketsModule],
  controllers: [PaymentsController],
  providers: [PaymentsService, InvoiceExportService],
  exports: [InvoiceExportService],
})
export class PaymentsModule {}
