import { Module } from '@nestjs/common';
import { TicketsController } from './tickets.controller.js';
import { TicketsService } from './tickets.service.js';
import { TicketUpgradeService } from './ticket-upgrade.service.js';

/** Administração de ingressos (/tickets): listar, detalhar, revogar/restaurar, reemitir QR, upgrade. */
@Module({ controllers: [TicketsController], providers: [TicketsService, TicketUpgradeService], exports: [TicketUpgradeService] })
export class TicketsModule {}
