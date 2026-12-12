import { Module } from '@nestjs/common';
import { ParticipantsController } from './participants.controller.js';
import { ParticipantsService } from './participants.service.js';

/** Participantes (/participants*): ativos do dia, ficha, telefone e revelação auditada do CPF. */
@Module({ controllers: [ParticipantsController], providers: [ParticipantsService], exports: [ParticipantsService] })
export class ParticipantsModule {}
