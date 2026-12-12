import { randomBytes } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { AppConfig } from '../../config/app-config.js';
import { CryptoService } from '../../infra/crypto/crypto.service.js';

const TOKEN_BYTES = 20; // 160 bits
const NONCE_BYTES = 16;

/**
 * Token do formulário de fechamento (F9): 160 bits derivados por HMAC(APP_SECRET, "order-form:v1" ‖ id ‖ nonce).
 * O banco guarda só `form_nonce` e o SHA-256 do token (`form_token_hash`); o link é re-derivável a qualquer momento
 * (`urlFor`) para o `{link_formulario}` dos modelos de WhatsApp. O token vai no FRAGMENTO da URL.
 */
@Injectable()
export class OrderFormTokenService {
  constructor(
    private readonly crypto: CryptoService,
    private readonly config: AppConfig,
  ) {}

  /** Novo nonce + hash do token para gravar no pedido (`orders.form_nonce`, `orders.form_token_hash`). */
  issue(orderId: string): { nonce: Buffer; tokenHash: string } {
    const nonce = randomBytes(NONCE_BYTES);
    return { nonce, tokenHash: this.hashToken(this.tokenFor(orderId, nonce)) };
  }

  /** Token (base64url) do pedido, derivado do id e do nonce guardado. */
  tokenFor(orderId: string, nonce: Uint8Array): string {
    const mac = this.crypto.hmac('order-form:v1', `${orderId}:${Buffer.from(nonce).toString('hex')}`);
    return Buffer.from(mac, 'hex').subarray(0, TOKEN_BYTES).toString('base64url');
  }

  /** SHA-256 (hex) do token, para consulta por `form_token_hash` (formulário público). */
  hashToken(token: string): string {
    return this.crypto.sha256Hex(token);
  }

  /** `${APP_URL}/formulario#<token>` */
  urlFor(orderId: string, nonce: Uint8Array): string {
    return `${this.config.env.APP_URL}/formulario#${this.tokenFor(orderId, nonce)}`;
  }
}
