import { describe, expect, it } from 'vitest';
import { isPrivateNetworkOrigin } from './csrf.guard.js';

const APP = 'http://127.0.0.1:5173';

describe('isPrivateNetworkOrigin (desenvolvimento acessado pela rede local)', () => {
  it('aceita IPs privados e nomes .local no mesmo protocolo da APP_URL, em qualquer porta', () => {
    for (const origin of [
      'http://172.16.0.172:5173',
      'http://192.168.0.50:5173',
      'http://10.1.2.3:5173',
      'http://172.31.255.1:5173',
      'http://notebook-victor.local:5173',
      'http://192.168.0.50:4173',
    ]) {
      expect(isPrivateNetworkOrigin(origin, APP)).toBe(true);
    }
  });

  it('recusa endereços públicos, outro protocolo e lixo', () => {
    for (const origin of [
      'http://8.8.8.8:5173',
      'http://172.32.0.1:5173',
      'http://192.169.0.1:5173',
      'https://192.168.0.50:5173',
      'http://evil.example:5173',
      'http://192.168.0.999:5173',
      'null',
      'nao-e-url',
    ]) {
      expect(isPrivateNetworkOrigin(origin, APP)).toBe(false);
    }
  });
});
