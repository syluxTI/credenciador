import { Writable } from 'node:stream';
import { describe, expect, it } from 'vitest';
import pino from 'pino';
import { REDACT_PATHS } from '../src/infra/logger/logger.config.js';

describe('logger: redaction', () => {
  it('censura cabeçalhos, senhas, tokens, códigos, payload de QR e documentos', () => {
    const lines: string[] = [];
    const destination = new Writable({
      write(chunk: Buffer, _encoding, callback) {
        lines.push(chunk.toString());
        callback();
      },
    });
    const logger = pino({ redact: { paths: REDACT_PATHS, censor: '[REDACTED]' } }, destination);
    logger.info({
      req: {
        headers: {
          authorization: 'Bearer abc',
          cookie: 'crd_session=segredo',
          'x-csrf-token': 'csrf',
          'user-agent': 'ok',
        },
        body: { password: 'senha' },
      },
      res: { headers: { 'set-cookie': 'crd_session=novo' } },
      password: 'senha-1',
      body: {
        passwordConfirmation: 'senha-2',
        code: '123456',
        token: 'tok',
        payload: 'CRD1:ABC',
        document: '52998224725',
        inner: { deep: { flowToken: 'ft' } },
      },
      qrPayload: 'CRD1:XYZ',
      visible: 'mantido',
    });
    const text = lines.join('');
    for (const secret of [
      'Bearer abc',
      'segredo',
      'csrf"',
      'crd_session=novo',
      'senha-1',
      'senha-2',
      '123456',
      '"tok"',
      'CRD1:',
      '52998224725',
      '"ft"',
      '"senha"',
    ]) {
      expect(text, secret).not.toContain(secret);
    }
    expect(text).toContain('mantido');
    expect(text).toContain('[REDACTED]');
  });
});
