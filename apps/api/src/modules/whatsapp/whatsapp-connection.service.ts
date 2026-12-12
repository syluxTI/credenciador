import { Injectable } from '@nestjs/common';
import type { SaveWhatsappConnectionRequest, WhatsappConnection } from '@credenciador/shared';
import type { Request } from 'express';
import { AppException } from '../../common/app-exception.js';
import type { AuthUser } from '../../common/auth/auth.types.js';
import { AppConfig } from '../../config/app-config.js';
import { CryptoService } from '../../infra/crypto/crypto.service.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import { instanceStatus, UazapiError, type UazapiConnection } from './uazapi-client.js';

const PURPOSE = 'whatsapp-connection';
const ID = 'default';

export interface ResolvedConnection {
  conn: UazapiConnection;
  source: 'database' | 'env';
  tokenHint: string;
  updatedAt: Date | null;
}

const hostOf = (baseUrl: string): string => {
  try {
    return new URL(baseUrl).host;
  } catch {
    return 'invalida';
  }
};

/** Conexão com a uazapi: o que foi salvo pela tela (token cifrado) vale mais que UAZAPI_URL/UAZAPI_TOKEN. */
@Injectable()
export class WhatsappConnectionService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly crypto: CryptoService,
    private readonly config: AppConfig,
    private readonly audit: AuditService,
  ) {}

  async resolve(): Promise<ResolvedConnection | null> {
    const row = await this.prisma.whatsappConnection.findUnique({ where: { id: ID } });
    if (row) {
      try {
        return {
          conn: { baseUrl: row.baseUrl, token: this.crypto.open(PURPOSE, row.tokenCiphertext) },
          source: 'database',
          tokenHint: row.tokenHint,
          updatedAt: row.updatedAt,
        };
      } catch {
        // chave trocada ou dado corrompido: trata como sem conexão salva (o admin salva de novo)
      }
    }
    const { UAZAPI_URL, UAZAPI_TOKEN } = this.config.env;
    if (UAZAPI_URL && UAZAPI_TOKEN) {
      return {
        conn: { baseUrl: UAZAPI_URL.replace(/\/+$/, ''), token: UAZAPI_TOKEN },
        source: 'env',
        tokenHint: UAZAPI_TOKEN.slice(-4),
        updatedAt: null,
      };
    }
    return null;
  }

  async isConfigured(): Promise<boolean> {
    return (await this.resolve()) !== null;
  }

  /** Estado ao vivo (consulta /instance/status). */
  async describe(): Promise<WhatsappConnection> {
    const resolved = await this.resolve();
    if (!resolved) {
      return { configured: false, source: null, baseUrl: null, tokenHint: null, state: 'unconfigured', connected: false, error: null, updatedAt: null };
    }
    const base = {
      configured: true,
      source: resolved.source,
      baseUrl: resolved.conn.baseUrl,
      tokenHint: resolved.tokenHint,
      updatedAt: resolved.updatedAt?.toISOString() ?? null,
    };
    try {
      const status = await instanceStatus(resolved.conn);
      const state = status.connected ? 'connected' : 'disconnected';
      return { ...base, state, connected: status.connected, error: status.connected ? null : 'A instância está desconectada do WhatsApp.' };
    } catch (error) {
      const message = error instanceof UazapiError ? error.message : 'Não foi possível consultar a uazapi.';
      return { ...base, state: 'error', connected: false, error: message };
    }
  }

  async save(input: SaveWhatsappConnectionRequest, actor: AuthUser, request: Request): Promise<WhatsappConnection> {
    if (this.config.env.APP_ENV === 'production' && !input.baseUrl.startsWith('https://')) {
      throw new AppException('VALIDATION_ERROR', 422, 'A Server URL deve usar https.', {
        details: [{ path: 'baseUrl', message: 'Use uma URL https.' }],
      });
    }
    const current = await this.prisma.whatsappConnection.findUnique({ where: { id: ID } });
    let token = input.token;
    if (!token) {
      if (current) {
        try {
          token = this.crypto.open(PURPOSE, current.tokenCiphertext);
        } catch {
          token = undefined;
        }
      }
      if (!token) {
        throw new AppException('VALIDATION_ERROR', 422, 'Informe o token da instância.', {
          details: [{ path: 'token', message: 'Informe o token da instância.' }],
        });
      }
    }
    const data = {
      baseUrl: input.baseUrl,
      tokenCiphertext: this.crypto.seal(PURPOSE, token),
      tokenHint: token.slice(-4),
      updatedById: actor.id,
    };
    await this.prisma.whatsappConnection.upsert({ where: { id: ID }, create: { id: ID, ...data }, update: data });
    await this.audit.record({
      action: 'whatsapp.connection.updated',
      outcome: 'SUCCESS',
      actor: { userId: actor.id, roles: actor.roles, label: actor.name },
      entityType: 'whatsapp_connection',
      entityId: ID,
      metadata: { host: hostOf(input.baseUrl) },
      request,
    });
    return this.describe();
  }

  async remove(actor: AuthUser, request: Request): Promise<WhatsappConnection> {
    const current = await this.prisma.whatsappConnection.findUnique({ where: { id: ID } });
    if (current) {
      await this.prisma.whatsappConnection.delete({ where: { id: ID } });
      await this.audit.record({
        action: 'whatsapp.connection.removed',
        outcome: 'SUCCESS',
        actor: { userId: actor.id, roles: actor.roles, label: actor.name },
        entityType: 'whatsapp_connection',
        entityId: ID,
        metadata: { host: hostOf(current.baseUrl) },
        request,
      });
    }
    return this.describe();
  }
}
