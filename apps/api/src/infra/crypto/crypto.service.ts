import { createCipheriv, createDecipheriv, createHash, createHmac, hkdfSync, randomBytes, timingSafeEqual } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { AppConfig } from '../../config/app-config.js';

/** SHA-256 em hexadecimal (64 caracteres) — o que o banco guarda de tokens e códigos. */
export function sha256Hex(value: string | Uint8Array): string {
  return createHash('sha256').update(value).digest('hex');
}

/** HMAC-SHA256 em hexadecimal. */
export function hmacHex(key: string | Uint8Array, value: string | Uint8Array): string {
  return createHmac('sha256', key).update(value).digest('hex');
}

/** Token aleatório (CSPRNG) em Base64URL. 32 bytes = 256 bits. */
export function randomToken(bytes = 32): string {
  return randomBytes(bytes).toString('base64url');
}

/** Comparação em tempo constante de duas strings (inclusive de tamanhos diferentes). */
export function safeEqual(a: string, b: string): boolean {
  const left = createHash('sha256').update(a).digest();
  const right = createHash('sha256').update(b).digest();
  return timingSafeEqual(left, right) && a.length === b.length;
}

/** Deriva uma chave de 32 bytes por propósito (HKDF-SHA256) a partir de um segredo-mestre. */
export function deriveKey(secret: string, purpose: string): Buffer {
  return Buffer.from(hkdfSync('sha256', secret, 'credenciador/v1', purpose, 32));
}

@Injectable()
export class CryptoService {
  private readonly keys = new Map<string, Buffer>();

  constructor(private readonly config: AppConfig) {}

  /** Chave derivada de APP_SECRET para um propósito (ex.: "csrf", "otp", "rate-limit"). */
  key(purpose: string): Buffer {
    let key = this.keys.get(purpose);
    if (!key) {
      key = deriveKey(this.config.env.APP_SECRET, purpose);
      this.keys.set(purpose, key);
    }
    return key;
  }

  randomToken(bytes = 32): string {
    return randomToken(bytes);
  }

  sha256Hex(value: string | Uint8Array): string {
    return sha256Hex(value);
  }

  /** HMAC (hex) com a chave derivada do propósito. */
  hmac(purpose: string, value: string | Uint8Array): string {
    return hmacHex(this.key(purpose), value);
  }

  /** Hash de um identificador sensível (documento, e-mail, IP) para compor chaves de rate limit e logs. */
  identifierHash(value: string): string {
    return this.hmac('identifier', value).slice(0, 32);
  }

  safeEqual(a: string, b: string): boolean {
    return safeEqual(a, b);
  }

  /** Cifra um texto (AES-256-GCM, chave do propósito). Formato: v1.<iv>.<tag>.<dados>, tudo em Base64URL. */
  seal(purpose: string, plaintext: string): string {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', this.key(purpose), iv);
    const data = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
    return ['v1', iv.toString('base64url'), cipher.getAuthTag().toString('base64url'), data.toString('base64url')].join('.');
  }

  /** Decifra o resultado de `seal`. Lança erro se o texto foi adulterado ou é de outro propósito. */
  open(purpose: string, sealed: string): string {
    const [version, iv, tag, data] = sealed.split('.');
    if (version !== 'v1' || !iv || !tag || data === undefined) throw new Error('Texto cifrado inválido');
    const decipher = createDecipheriv('aes-256-gcm', this.key(purpose), Buffer.from(iv, 'base64url'));
    decipher.setAuthTag(Buffer.from(tag, 'base64url'));
    return Buffer.concat([decipher.update(Buffer.from(data, 'base64url')), decipher.final()]).toString('utf8');
  }
}
