import { Module } from '@nestjs/common';
import { AnnouncementsService } from './announcements.service.js';
import { NoticesController } from './notices.controller.js';
import { NoticesService } from './notices.service.js';

/** Avisos e comunicados (F14, F15): /notices*, /announcements*. Agendador de 30 s no AnnouncementsService. */
@Module({
  controllers: [NoticesController],
  providers: [NoticesService, AnnouncementsService],
  exports: [NoticesService],
})
export class NoticesModule {}
