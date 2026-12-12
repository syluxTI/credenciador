import { hash } from '@node-rs/argon2';
import { describe, expect, it } from 'vitest';
import { AppException } from '../../common/app-exception.js';
import { ARGON2_OPTIONS, PasswordService } from './password.service.js';

describe('PasswordService', () => {
  const service = new PasswordService();

  it('hash Argon2id com os parâmetros OWASP (m=19456, t=2, p=1) e verificação', async () => {
    const hashed = await service.hash('Uma-Senha-Muito-Boa-91');
    expect(hashed).toMatch(/^\$argon2id\$v=19\$m=19456,t=2,p=1\$/);
    expect(ARGON2_OPTIONS).toMatchObject({ memoryCost: 19_456, timeCost: 2, parallelism: 1 });
    expect(await service.verify(hashed, 'Uma-Senha-Muito-Boa-91')).toBe(true);
    expect(await service.verify(hashed, 'Uma-Senha-Muito-Boa-92')).toBe(false);
    expect(await service.verify('hash-malformado', 'x')).toBe(false);
    expect(service.needsRehash(hashed)).toBe(false);
  });

  it('needsRehash detecta parâmetros fracos e hashes de outros algoritmos', async () => {
    const weak = await hash('abc', { algorithm: 2, memoryCost: 4096, timeCost: 1, parallelism: 1 });
    expect(service.needsRehash(weak)).toBe(true);
    expect(service.needsRehash('$2b$10$abcdefghijklmnopqrstuuabcdefghijklmnopqrstuvwxyz0123')).toBe(true);
  });

  it('verifyPhantom gasta tempo comparável a uma verificação real e devolve false', async () => {
    const real = await service.hash('Senha-Real-Para-Medir-1');
    await service.verifyPhantom('aquecimento');
    const t0 = performance.now();
    await service.verify(real, 'errada');
    const realMs = performance.now() - t0;
    const t1 = performance.now();
    expect(await service.verifyPhantom('errada')).toBe(false);
    const phantomMs = performance.now() - t1;
    // Folgado de propósito (a máquina de testes roda vários processos): o que importa é que há uma verificação
    // Argon2 completa (dezenas de ms), não um retorno imediato.
    expect(phantomMs).toBeGreaterThan(Math.max(3, realMs * 0.2));
    expect(phantomMs).toBeLessThan(realMs * 5 + 200);
  });

  describe('validatePolicy', () => {
    const weak = (password: string, context = {}): void => {
      expect(() => service.validatePolicy(password, context)).toThrow(AppException);
      try {
        service.validatePolicy(password, context);
      } catch (error) {
        expect(error).toMatchObject({ code: 'WEAK_PASSWORD', status: 422 });
      }
    };

    it('recusa curta, longa demais, comum (inclui pt-BR) e repetida', () => {
      weak('1234567');
      weak('a'.repeat(129));
      weak('12345678');
      weak('Senha123');
      weak('SENHA123');
      weak('qwertyuiop');
      weak('flamengo');
      weak('brasil2026');
      weak('minhasenha');
      weak('aaaaaaaaa');
    });

    it('recusa senha que contém e-mail, documento ou nome do titular', () => {
      weak('maria.silva-2026x', { email: 'maria.silva@exemplo.com' });
      weak('x52998224725x', { document: '529.982.247-25' });
      weak('meu cpf 529.982.247-25 ok', { document: '52998224725' });
      weak('Fernandes-forte-9', { name: 'Joana Fernandes de Souza' });
    });

    it('aceita senhas boas sem exigir composição (frases longas) e o nome curto do titular não bloqueia', () => {
      expect(() => service.validatePolicy('correto cavalo bateria grampo')).not.toThrow();
      expect(() =>
        service.validatePolicy('Tr0ca-esta-senha!', { email: 'ana@exemplo.com', name: 'Ana Lu' }),
      ).not.toThrow();
      expect(() => service.validatePolicy('abcdefghijklmnop')).not.toThrow();
      expect(() => service.validatePolicy('a'.repeat(128).replace(/a(?=a{2}$)/, 'b'))).not.toThrow();
    });
  });
});
