import { describe, expect, it } from 'vitest';
import { AppConfig } from '../../config/app-config.js';
import { loadEnv } from '../../config/env.js';
import { CryptoService, deriveKey, hmacHex, randomToken, safeEqual, sha256Hex } from './crypto.service.js';

describe('crypto', () => {
  it('sha256Hex e hmacHex conhecidos', () => {
    expect(sha256Hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    expect(hmacHex('key', 'The quick brown fox jumps over the lazy dog')).toBe(
      'f7bc83f430538424b13298e6aa6fb143ef4d59a14946175997479dbc2d1a3cd8',
    );
  });

  it('randomToken: Base64URL de 256 bits, sem repetição', () => {
    const a = randomToken();
    expect(a).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(randomToken()).not.toBe(a);
    expect(Buffer.from(a, 'base64url')).toHaveLength(32);
  });

  it('safeEqual: igualdade em tempo constante, inclusive com tamanhos diferentes', () => {
    expect(safeEqual('abc', 'abc')).toBe(true);
    expect(safeEqual('abc', 'abd')).toBe(false);
    expect(safeEqual('abc', 'abcd')).toBe(false);
    expect(safeEqual('', '')).toBe(true);
  });

  it('deriveKey: HKDF determinístico e separado por propósito e segredo', () => {
    expect(deriveKey('segredo', 'csrf').equals(deriveKey('segredo', 'csrf'))).toBe(true);
    expect(deriveKey('segredo', 'csrf').equals(deriveKey('segredo', 'otp'))).toBe(false);
    expect(deriveKey('segredo', 'csrf').equals(deriveKey('outro', 'csrf'))).toBe(false);
    expect(deriveKey('segredo', 'csrf')).toHaveLength(32);
  });

  it('CryptoService: chaves derivadas de APP_SECRET; identifierHash não revela o valor', () => {
    const service = new CryptoService(
      new AppConfig(
        loadEnv({
          DATABASE_URL: 'postgresql://x:y@h/d',
          APP_SECRET: 'segredo-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
        }),
      ),
    );
    expect(service.hmac('csrf', 'sessao-1')).toBe(service.hmac('csrf', 'sessao-1'));
    expect(service.hmac('csrf', 'sessao-1')).not.toBe(service.hmac('otp', 'sessao-1'));
    const hashed = service.identifierHash('52998224725');
    expect(hashed).toMatch(/^[0-9a-f]{32}$/);
    expect(hashed).not.toContain('52998224725');
  });

  it('seal/open: ida e volta, IV aleatório, propósito errado e adulteração falham', () => {
    const service = new CryptoService(new AppConfig(loadEnv({ DATABASE_URL: 'postgresql://x@localhost/x' })));
    const sealed = service.seal('whatsapp-connection', 'segredo-123');
    expect(sealed).not.toContain('segredo-123');
    expect(service.open('whatsapp-connection', sealed)).toBe('segredo-123');
    expect(service.seal('whatsapp-connection', 'segredo-123')).not.toBe(sealed);
    expect(() => service.open('outro', sealed)).toThrow();
    const parts = sealed.split('.');
    parts[3] = Buffer.from('adulterado').toString('base64url');
    expect(() => service.open('whatsapp-connection', parts.join('.'))).toThrow();
  });
});
