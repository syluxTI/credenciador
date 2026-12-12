import { Module } from '@nestjs/common';
import { OrdersModule } from '../orders/orders.module.js';
import { TicketsModule } from '../tickets/tickets.module.js';
import { ApprovalsController } from './approvals.controller.js';
import { ApprovalsService } from './approvals.service.js';

/** Aprovações de desconto e cancelamento, e upgrade de ingresso. */
@Module({ imports: [OrdersModule, TicketsModule], controllers: [ApprovalsController], providers: [ApprovalsService] })
export class ApprovalsModule {}
