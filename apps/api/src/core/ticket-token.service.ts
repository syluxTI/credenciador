import { createHmac, randomBytes } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import {
  buildQrPayload,
  encodeCrockford,
  formatShortCode,
  normalizeShortCode,
  parseNativeQr,
  QR_TOKEN_LENGTH,
  SHORT_CODE_LENGTH,
} from '@credenciador/shared';
import { AppConfig } from '../config/app-config.js';
import type { Ticket } from '../generated/prisma/client.js';
import { sha256Hex } from '../infra/crypto/crypto.service.js';
import type { TxClient } from '../infra/prisma/prisma.service.js';

/** Rótulos de domínio das derivações (docs/04 §5.2). */
const QR_LABEL = 'qr:v1';
const CODE_LABEL = 'code:v1';
const NONCE_BYTES = 16;

type TokenSource = Pick<Ticket, 'id' | 'tokenNonce' | 'tokenVersion' | 'digitalIssuedAt'>;

export interface TicketPresentation {
  /** Conteúdo do QR nativo: "CRD1:" + 32 caracteres. */
  qrPayload: string;
  /** Código digitável "XXXXX-XXXXX". */
  shortCode: string;
}

/**
 * Credencial digital do ingresso (QR nativo + código curto), conforme docs/04 §5.2.
 *
 *   token  = Base32Crockford( HMAC-SHA256(QR_TOKEN_SECRET, "qr:v1"  | id | nonce | versão) )[0..160 bits]
 *   código = Base32Crockford( HMAC-SHA256(QR_TOKEN_SECRET, "code:v1" | id | nonce | versão) )[0..50 bits]
 *
 * O banco guarda só `token_nonce` e os hashes SHA-256; o token é recalculado para reexibição. Sem
 * QR_TOKEN_SECRET um vazamento do banco não permite fabricar QR Codes.
 */
@Injectable()
export class TicketTokenService {
  constructor(private readonly config: AppConfig) {}

  /**
   * Emite a credencial digital do ingresso. Idempotente: se já foi emitida, não faz nada.
   * Roda dentro da transação do chamador (ex.: conclusão do primeiro acesso).
   */
  async issue(tx: TxClient, ticketId: string): Promise<void> {
    const ticket = await tx.ticket.findUniqueOrThrow({
      where: { id: ticketId },
      select: { id: true, tokenNonce: true, tokenVersion: true, digitalIssuedAt: true },
    });
    if (ticket.digitalIssuedAt && ticket.tokenNonce) return;
    await this.writeCredential(tx, ticket.id, ticket.tokenVersion, true);
  }

  /**
   * Garantia de emissão no ATO de criar o ingresso (importação, transferência, seed) — docs/04 §8.1.
   * Deve ser chamada na MESMA transação que criou o ingresso, para que nenhum ingresso exista sem credencial.
   */
  async issueForNewTicket(tx: TxClient, ticketId: string): Promise<void> {
    await this.issue(tx, ticketId);
  }

  /** Versão em lote de {@link issueForNewTicket} (ex.: um lote de importação). */
  async issueForNewTickets(tx: TxClient, ticketIds: readonly string[]): Promise<void> {
    for (const ticketId of ticketIds) await this.issue(tx, ticketId);
  }

  /** Reemissão: versão + 1 e novo nonce — o QR e o código antigos deixam de valer. */
  async reissue(tx: TxClient, ticketId: string): Promise<void> {
    const ticket = await tx.ticket.findUniqueOrThrow({
      where: { id: ticketId },
      select: { tokenVersion: true },
    });
    await this.writeCredential(tx, ticketId, ticket.tokenVersion + 1, false);
  }

  /** Conteúdo exibível ao titular, recalculado do nonce. `null` quando a credencial ainda não foi emitida. */
  present(ticket: TokenSource): TicketPresentation | null {
    if (!ticket.tokenNonce || !ticket.digitalIssuedAt) return null;
    const { token, code } = this.derive(ticket.id, ticket.tokenNonce, ticket.tokenVersion);
    return { qrPayload: buildQrPayload(token), shortCode: formatShortCode(code) };
  }

  /** SHA-256 do token (32 caracteres Crockford, maiúsculas) ou de um QR "CRD1:..." completo. */
  hashToken(tokenOrPayload: string): string {
    const token = parseNativeQr(tokenOrPayload) ?? tokenOrPayload.trim().toUpperCase();
    return sha256Hex(token);
  }

  /**
   * HMAC-SHA256 (hex) do código curto normalizado (O→0, I/L→1, sem hífen/espaço), com chave derivada de
   * QR_TOKEN_SECRET (docs/04 §8.1). O código tem só 50 bits: um SHA-256 puro seria recuperável por força
   * bruta a partir de um vazamento do banco; com a chave, o hash não é atacável sem o segredo.
   */
  hashShortCode(code: string): string {
    return createHmac('sha256', this.shortCodeKey()).update(normalizeShortCode(code)).digest('hex');
  }

  /** Chave de uso único do hash do código curto, derivada (separação de domínio) do segredo do QR. */
  private shortCodeKey(): Buffer {
    return createHmac('sha256', this.config.env.QR_TOKEN_SECRET).update('short-code-hash:v1').digest();
  }

  private async writeCredential(tx: TxClient, ticketId: string, version: number, firstIssue: boolean): Promise<void> {
    const nonce = randomBytes(NONCE_BYTES);
    const { token, code } = this.derive(ticketId, nonce, version);
    // Primeira emissão com compare-and-set (docs/04 §8.4): emissões concorrentes não sobrescrevem o QR já exibido.
    await tx.ticket.updateMany({
      where: firstIssue ? { id: ticketId, tokenNonce: null } : { id: ticketId },
      data: {
        tokenNonce: new Uint8Array(nonce),
        tokenVersion: version,
        tokenHash: sha256Hex(token),
        shortCodeHash: this.hashShortCode(code),
        digitalIssuedAt: new Date(),
      },
    });
  }

  private derive(ticketId: string, nonce: Uint8Array, version: number): { token: string; code: string } {
    return {
      token: encodeCrockford(this.hmac(QR_LABEL, ticketId, nonce, version), QR_TOKEN_LENGTH),
      code: encodeCrockford(this.hmac(CODE_LABEL, ticketId, nonce, version), SHORT_CODE_LENGTH),
    };
  }

  private hmac(label: string, ticketId: string, nonce: Uint8Array, version: number): Buffer {
    const separator = Buffer.from('|');
    return createHmac('sha256', this.config.env.QR_TOKEN_SECRET)
      .update(
        Buffer.concat([
          Buffer.from(label),
          separator,
          Buffer.from(ticketId),
          separator,
          nonce,
          separator,
          Buffer.from(String(version)),
        ]),
      )
      .digest();
  }
}
