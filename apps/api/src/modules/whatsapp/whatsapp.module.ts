import { Module } from '@nestjs/common';
import { StaffAccessService } from './staff-access.service.js';
import { StaffAccessController, WhatsappConnectionController } from './whatsapp.controller.js';
import { WhatsappConnectionService } from './whatsapp-connection.service.js';

/** Conexão uazapi e envio do acesso da equipe pelo WhatsApp. Registrar ANTES do UsersModule. */
@Module({
  controllers: [WhatsappConnectionController, StaffAccessController],
  providers: [WhatsappConnectionService, StaffAccessService],
  exports: [WhatsappConnectionService, StaffAccessService],
})
export class WhatsappModule {}
