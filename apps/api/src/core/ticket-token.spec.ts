import { randomBytes } from 'node:crypto';
import { parseNativeQr, parseShortCode, QR_PREFIX } from '@credenciador/shared';
import { describe, expect, it } from 'vitest';
import { AppConfig } from '../config/app-config.js';
import { loadEnv } from '../config/env.js';
import { sha256Hex } from '../infra/crypto/crypto.service.js';
import { TicketTokenService } from './ticket-token.service.js';

const config = (secret: string): AppConfig =>
  new AppConfig(loadEnv({ DATABASE_URL: 'postgresql://x:y@localhost:5432/z', QR_TOKEN_SECRET: secret }));

const nonce = Buffer.from('00112233445566778899aabbccddeeff', 'hex');
const ticket = (overrides: Record<string, unknown> = {}) => ({
  id: '0192a7c0-0000-7000-8000-000000000001',
  tokenNonce: new Uint8Array(nonce),
  tokenVersion: 0,
  digitalIssuedAt: new Date(),
  ...overrides,
});

describe('TicketTokenService.present', () => {
  const service = new TicketTokenService(config('segredo-de-teste-qr-0123456789abcdef-0123'));

  it('é determinístico para o mesmo ticket/nonce/versão', () => {
    expect(service.present(ticket())).toEqual(service.present(ticket()));
  });

  it('devolve QR "CRD1:" + 32 caracteres Crockford e código curto XXXXX-XXXXX', () => {
    const presentation = service.present(ticket());
    expect(presentation?.qrPayload).toMatch(/^CRD1:[0-9A-HJKMNP-TV-Z]{32}$/);
    expect(presentation?.shortCode).toMatch(/^[0-9A-HJKMNP-TV-Z]{5}-[0-9A-HJKMNP-TV-Z]{5}$/);
    expect(parseNativeQr(presentation?.qrPayload ?? '')).toHaveLength(32);
    expect(parseShortCode(presentation?.shortCode ?? '')).toHaveLength(10);
  });

  it('muda com o nonce, a versão, o id do ingresso e o segredo; token e código derivam de rótulos distintos', () => {
    const base = service.present(ticket());
    expect(service.present(ticket({ tokenNonce: new Uint8Array(randomBytes(16)) }))).not.toEqual(base);
    expect(service.present(ticket({ tokenVersion: 1 }))?.qrPayload).not.toBe(base?.qrPayload);
    expect(service.present(ticket({ id: '0192a7c0-0000-7000-8000-000000000002' }))?.qrPayload).not.toBe(
      base?.qrPayload,
    );
    const other = new TicketTokenService(config('outro-segredo-de-teste-qr-0123456789abcdef'));
    expect(other.present(ticket())?.qrPayload).not.toBe(base?.qrPayload);
    // o código curto não é um prefixo do token (rótulos de domínio diferentes)
    const token = (base?.qrPayload ?? '').slice(QR_PREFIX.length);
    expect(token.startsWith((base?.shortCode ?? '').replace('-', ''))).toBe(false);
  });

  it('sem credencial emitida devolve null', () => {
    expect(service.present(ticket({ tokenNonce: null, digitalIssuedAt: null }))).toBeNull();
  });

  it('o payload não contém dado pessoal nem o id do ingresso', () => {
    const presentation = service.present(ticket());
    const text = `${presentation?.qrPayload} ${presentation?.shortCode}`.toLowerCase();
    expect(text).not.toContain('0192a7c0');
    expect(text).not.toMatch(/@|cpf|cnpj/);
  });

  it('hashToken aceita token puro ou payload completo, em qualquer caixa; hashShortCode normaliza', () => {
    const presentation = service.present(ticket());
    const token = (presentation?.qrPayload ?? '').slice(QR_PREFIX.length);
    expect(service.hashToken(presentation?.qrPayload ?? '')).toBe(sha256Hex(token));
    expect(service.hashToken(token)).toBe(sha256Hex(token));
    expect(service.hashToken(` ${presentation?.qrPayload.toLowerCase()} `)).toBe(sha256Hex(token));
    const code = (presentation?.shortCode ?? '').replace('-', '');
    // HMAC com chave derivada do segredo (§8.1): hex de 64 caracteres e diferente do SHA-256 puro
    const hashed = service.hashShortCode(presentation?.shortCode ?? '');
    expect(hashed).toMatch(/^[0-9a-f]{64}$/);
    expect(hashed).not.toBe(sha256Hex(code));
    expect(
      service.hashShortCode(` ${code.toLowerCase().slice(0, 5)} - ${code.slice(5).toLowerCase()} `),
    ).toBe(hashed);
    expect(service.hashShortCode('abcde-0o1il')).toBe(service.hashShortCode('ABCDE-00111'));
  });

  it('o hash do código curto depende do segredo (HMAC)', () => {
    const other = new TicketTokenService(config('outro-segredo-de-teste-qr-0123456789abcdef'));
    expect(other.hashShortCode('ABCDE-FGHJK')).not.toBe(service.hashShortCode('ABCDE-FGHJK'));
  });

  it('unicidade estatística: 2000 nonces geram 2000 tokens e códigos distintos', () => {
    const tokens = new Set<string>();
    const codes = new Set<string>();
    for (let i = 0; i < 2000; i++) {
      const presentation = service.present(ticket({ tokenNonce: new Uint8Array(randomBytes(16)) }));
      tokens.add(presentation?.qrPayload ?? '');
      codes.add(presentation?.shortCode ?? '');
    }
    expect(tokens.size).toBe(2000);
    expect(codes.size).toBe(2000);
  });
});
