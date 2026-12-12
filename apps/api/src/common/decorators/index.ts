import { createParamDecorator, type ExecutionContext, SetMetadata } from '@nestjs/common';
import type { Request } from 'express';
import type { Role } from '@credenciador/shared';
import type { AuthContext, AuthSession, AuthUser } from '../auth/auth.types.js';
import { AppException } from '../app-exception.js';

export const IS_PUBLIC_KEY = 'crd:isPublic';
export const ROLES_KEY = 'crd:roles';
export const ALLOW_PASSWORD_CHANGE_KEY = 'crd:allowPasswordChangeRequired';
export const RAW_RESPONSE_KEY = 'crd:rawResponse';

/** Rota sem sessão (login, config pública, health...). Sem isto, a rota exige sessão válida. */
export const Public = (): MethodDecorator & ClassDecorator => SetMetadata(IS_PUBLIC_KEY, true);

/** Perfis autorizados (a pessoa precisa ter QUALQUER UM). Use os grupos: @Roles(...ROLE_GROUPS.CLIENT_DESK). OBRIGATÓRIO em toda rota não pública: sem ele o RolesGuard nega (403). */
export const Roles = (...roles: readonly Role[]): MethodDecorator & ClassDecorator => SetMetadata(ROLES_KEY, [...roles]);

/** Libera a rota mesmo com troca de senha obrigatória pendente (sessão, logout, troca de senha). */
export const AllowPasswordChangeRequired = (): MethodDecorator & ClassDecorator =>
  SetMetadata(ALLOW_PASSWORD_CHANGE_KEY, true);

/**
 * Resposta que NÃO passa pelo schema de saída do contrato (ex.: download de arquivo). Use com parcimônia:
 * o teste de cobertura exige `@ZodResponse(...)` em toda rota com corpo, salvo as marcadas aqui.
 */
export const RawResponse = (): MethodDecorator & ClassDecorator => SetMetadata(RAW_RESPONSE_KEY, true);

function requireAuth(context: ExecutionContext): AuthContext {
  const auth = context.switchToHttp().getRequest<Request>().auth;
  if (!auth) throw new AppException('UNAUTHENTICATED', 401, 'Sessão ausente ou expirada. Entre novamente.');
  return auth;
}

/** Usuário autenticado (rotas não públicas). */
export const CurrentUser = createParamDecorator((_data: unknown, context: ExecutionContext): AuthUser => {
  return requireAuth(context).user;
});

/** Sessão atual (rotas não públicas). */
export const CurrentSession = createParamDecorator(
  (_data: unknown, context: ExecutionContext): AuthSession => {
    return requireAuth(context).session;
  },
);
