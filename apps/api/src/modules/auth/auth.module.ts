import { Global, Module } from '@nestjs/common';
import { AuthController } from './auth.controller.js';
import { AuthService } from './auth.service.js';
import { InviteService } from './invite.service.js';
import { SessionService } from './session.service.js';

/** Global: SessionService/AuthService são usados por primeiro acesso, redefinição de senha, perfil e usuários. */
@Global()
@Module({
  controllers: [AuthController],
  providers: [AuthService, SessionService, InviteService],
  exports: [AuthService, SessionService, InviteService],
})
export class AuthModule {}
