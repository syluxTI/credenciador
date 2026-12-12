import { Module } from '@nestjs/common';
import { ComposeService } from './compose.service.js';
import { MessagingController } from './messaging.controller.js';
import { TemplatesService } from './templates.service.js';

/** Modelos de WhatsApp e contatos (/message-templates*, /participants/:id/whatsapp, /whatsapp-contacts). */
@Module({ controllers: [MessagingController], providers: [TemplatesService, ComposeService] })
export class MessagingModule {}
