import { HTTP_CODE_METADATA, METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants.js';
import { RequestMethod, type Type } from '@nestjs/common';
import { ModulesContainer, Reflector } from '@nestjs/core';
import type { Role } from '@credenciador/shared';
import { GLOBAL_PREFIX } from '../../src/app.setup.js';
import {
  ALLOW_PASSWORD_CHANGE_KEY,
  IS_PUBLIC_KEY,
  RAW_RESPONSE_KEY,
  ROLES_KEY,
} from '../../src/common/decorators/index.js';
import type { TestApp } from './app.js';

export interface RegisteredRoute {
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE' | 'OPTIONS' | 'HEAD' | 'ALL';
  /** Caminho completo, com prefixo e parâmetros (/api/v1/tickets/:id). */
  path: string;
  controller: string;
  handler: string;
  isPublic: boolean;
  roles: Role[];
  allowPasswordChange: boolean;
  httpCode: number | undefined;
  rawResponse: boolean;
  /** Tem schema de saída do contrato (@ZodResponse / @ZodSerializerDto). */
  hasResponseSchema: boolean;
}

const METHODS: Record<number, RegisteredRoute['method']> = {
  [RequestMethod.GET]: 'GET',
  [RequestMethod.POST]: 'POST',
  [RequestMethod.PUT]: 'PUT',
  [RequestMethod.PATCH]: 'PATCH',
  [RequestMethod.DELETE]: 'DELETE',
  [RequestMethod.OPTIONS]: 'OPTIONS',
  [RequestMethod.HEAD]: 'HEAD',
  [RequestMethod.ALL]: 'ALL',
};

const join = (...parts: (string | string[] | undefined)[]): string =>
  '/' +
  parts
    .flatMap((part) => (Array.isArray(part) ? part.slice(0, 1) : [part]))
    .filter((part): part is string => typeof part === 'string' && part.length > 0)
    .map((part) => part.replace(/^\/+|\/+$/g, ''))
    .filter(Boolean)
    .join('/');

/** Todas as rotas HTTP registradas no app (varre os controladores de todos os módulos). */
export function listRoutes(ctx: TestApp): RegisteredRoute[] {
  const reflector = ctx.app.get(Reflector);
  const routes: RegisteredRoute[] = [];
  for (const moduleRef of ctx.app.get(ModulesContainer).values()) {
    for (const wrapper of moduleRef.controllers.values()) {
      const controller = wrapper.metatype as Type<unknown> | null;
      if (!controller) continue;
      const prefix = Reflect.getMetadata(PATH_METADATA, controller) as string | string[] | undefined;
      for (const handlerName of Object.getOwnPropertyNames(controller.prototype)) {
        const handler = (controller.prototype as Record<string, unknown>)[handlerName] as (
          ...args: unknown[]
        ) => unknown;
        if (typeof handler !== 'function' || handlerName === 'constructor') continue;
        const methodCode = Reflect.getMetadata(METHOD_METADATA, handler) as number | undefined;
        if (methodCode === undefined) continue;
        const sub = Reflect.getMetadata(PATH_METADATA, handler) as string | string[] | undefined;
        const targets = [handler, controller];
        routes.push({
          method: METHODS[methodCode] ?? 'ALL',
          path: join(GLOBAL_PREFIX, prefix, sub),
          controller: controller.name,
          handler: handlerName,
          isPublic: reflector.getAllAndOverride<boolean | undefined>(IS_PUBLIC_KEY, targets) === true,
          roles: reflector.getAllAndOverride<Role[] | undefined>(ROLES_KEY, targets) ?? [],
          allowPasswordChange:
            reflector.getAllAndOverride<boolean | undefined>(ALLOW_PASSWORD_CHANGE_KEY, targets) === true,
          httpCode: Reflect.getMetadata(HTTP_CODE_METADATA, handler) as number | undefined,
          rawResponse: reflector.getAllAndOverride<boolean | undefined>(RAW_RESPONSE_KEY, targets) === true,
          hasResponseSchema:
            reflector.getAllAndOverride<unknown>('ZOD_SERIALIZER_DTO_OPTIONS', targets) !== undefined,
        });
      }
    }
  }
  return routes;
}

export const describeRoute = (route: RegisteredRoute): string => `${route.method} ${route.path}`;
