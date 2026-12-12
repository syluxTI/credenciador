import { describe, expect, it } from 'vitest';
import { subscriptionBody, urlBase64ToUint8Array } from './use-push-subscription';

describe('Web Push (cliente)', () => {
  it('converte a chave VAPID base64url em bytes', () => {
    // "AQID-_8" = bytes 1,2,3,251,255 (base64url com - e _ e sem preenchimento)
    expect([...urlBase64ToUint8Array('AQID-_8')]).toEqual([1, 2, 3, 251, 255]);
  });

  it('monta o corpo da inscrição conforme o contrato e rejeita endpoint inseguro', () => {
    const make = (endpoint: string) =>
      ({
        toJSON: () => ({
          endpoint,
          keys: { p256dh: 'p'.repeat(20), auth: 'a'.repeat(12) },
        }),
      }) as unknown as PushSubscription;
    expect(subscriptionBody(make('https://push.example.com/abc'))).toEqual({
      endpoint: 'https://push.example.com/abc',
      keys: { p256dh: 'p'.repeat(20), auth: 'a'.repeat(12) },
    });
    expect(() => subscriptionBody(make('http://push.example.com/abc'))).toThrow();
  });
});
