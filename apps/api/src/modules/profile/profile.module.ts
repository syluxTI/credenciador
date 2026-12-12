import { Module } from '@nestjs/common';
import { ProfileController } from './profile.controller.js';
import { ProfileService } from './profile.service.js';

/** Perfil do usuário autenticado (/profile, troca de senha, sessões ativas, telefone). */
@Module({ controllers: [ProfileController], providers: [ProfileService] })
export class ProfileModule {}
