import { type CanActivate, type ExecutionContext, Injectable, Logger } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { hasAnyRole, type Role } from '@credenciador/shared';
import type { Request } from 'express';
import { AppException } from '../app-exception.js';
import { ROLES_KEY } from '../decorators/index.js';
import { isPublic } from './session.guard.js';

/** RBAC com negação por padrão: toda rota não pública PRECISA declarar @Roles(...). Vale "qualquer um dos perfis". */
@Injectable()
export class RolesGuard implements CanActivate {
  private readonly logger = new Logger(RolesGuard.name);

  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    if (isPublic(this.reflector, context)) return true;
    const roles = this.reflector.getAllAndOverride<Role[] | undefined>(ROLES_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!roles || roles.length === 0) {
      this.logger.error(
        `Rota sem @Roles(): ${context.getClass().name}.${context.getHandler().name}: acesso negado por padrão`,
      );
      throw new AppException('FORBIDDEN', 403, 'Você não tem permissão para acessar este recurso.');
    }
    const user = context.switchToHttp().getRequest<Request>().auth?.user;
    if (!user || !hasAnyRole(user.roles, roles)) {
      throw new AppException('FORBIDDEN', 403, 'Você não tem permissão para acessar este recurso.');
    }
    return true;
  }
}
