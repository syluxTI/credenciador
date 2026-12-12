import { Injectable } from '@nestjs/common';
import { hash, verify } from '@node-rs/argon2';
import {
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  UNNAMED_CUSTOMER_LABEL,
  normalizeSearchText,
  onlyDigits,
} from '@credenciador/shared';
import { AppException } from '../../common/app-exception.js';
import { COMMON_PASSWORDS } from './common-passwords.js';

/**
 * Parâmetros mínimos da OWASP Password Storage Cheat Sheet para Argon2id: m=19456 KiB (19 MiB), t=2, p=1.
 * `Algorithm` é um `const enum` no .d.ts da lib e não pode ser importado com isolatedModules: 2 = Argon2id.
 */
const ARGON2ID = 2;
export const ARGON2_OPTIONS = {
  algorithm: ARGON2ID,
  memoryCost: 19_456,
  timeCost: 2,
  parallelism: 1,
} as const;

export interface PasswordPolicyContext {
  email?: string | null;
  document?: string | null;
  name?: string | null;
}

@Injectable()
export class PasswordService {
  /** Hash de uma senha aleatória: usado para gastar o mesmo tempo quando o usuário não existe. */
  private phantomHash: Promise<string> | undefined;

  hash(password: string): Promise<string> {
    return hash(password, ARGON2_OPTIONS);
  }

  async verify(passwordHash: string, password: string): Promise<boolean> {
    try {
      return await verify(passwordHash, password);
    } catch {
      return false; // hash malformado nunca autentica
    }
  }

  /** true quando o hash foi gerado com parâmetros mais fracos que os atuais (rehash transparente no login). */
  needsRehash(passwordHash: string): boolean {
    const match = /^\$argon2id\$v=\d+\$m=(\d+),t=(\d+),p=(\d+)\$/.exec(passwordHash);
    if (!match) return true;
    const [, memory, time, parallelism] = match.map(Number);
    return (
      (memory ?? 0) < ARGON2_OPTIONS.memoryCost ||
      (time ?? 0) < ARGON2_OPTIONS.timeCost ||
      (parallelism ?? 0) < ARGON2_OPTIONS.parallelism
    );
  }

  /**
   * Verificação "fantasma": executa uma verificação Argon2 completa contra um hash descartável, para que
   * "usuário inexistente" leve o mesmo tempo que "senha errada". Sempre devolve false.
   */
  async verifyPhantom(password: string): Promise<false> {
    this.phantomHash ??= this.hash(`fantasma-${Math.random().toString(36)}-${Date.now()}`);
    await this.verify(await this.phantomHash, password);
    return false;
  }

  /**
   * Política de senha nova (docs/05 §2): 8 a 128 caracteres, sem regras de composição; recusa senhas comuns
   * e senhas que contenham e-mail, documento ou nome do titular. Lança WEAK_PASSWORD (422).
   */
  validatePolicy(password: string, context: PasswordPolicyContext = {}): void {
    const reason = this.policyViolation(password, context);
    if (reason) throw new AppException('WEAK_PASSWORD', 422, reason);
  }

  policyViolation(password: string, context: PasswordPolicyContext = {}): string | null {
    if (password.length < PASSWORD_MIN_LENGTH)
      return `A senha deve ter pelo menos ${PASSWORD_MIN_LENGTH} caracteres.`;
    if (password.length > PASSWORD_MAX_LENGTH)
      return `A senha deve ter no máximo ${PASSWORD_MAX_LENGTH} caracteres.`;

    const lowered = password.toLowerCase();
    if (COMMON_PASSWORDS.has(lowered) || COMMON_PASSWORDS.has(lowered.replace(/\s+/g, ''))) {
      return 'Esta senha é muito comum. Escolha uma senha mais difícil de adivinhar.';
    }
    if (/^(.)\1+$/.test(password)) return 'A senha não pode repetir o mesmo caractere.';

    const digits = onlyDigits(password);
    const document = context.document ? context.document.toUpperCase().replace(/[^0-9A-Z]/g, '') : '';
    if (
      document.length >= 6 &&
      (password
        .toUpperCase()
        .replace(/[^0-9A-Z]/g, '')
        .includes(document) ||
        (digits.length >= 6 && document.includes(digits)))
    ) {
      return 'A senha não pode conter o seu CPF ou CNPJ.';
    }
    if (context.email) {
      const email = context.email.toLowerCase();
      const local = email.split('@')[0] ?? '';
      if (lowered.includes(email) || (local.length >= 5 && lowered.includes(local))) {
        return 'A senha não pode conter o seu e-mail.';
      }
    }
    if (context.name && context.name !== UNNAMED_CUSTOMER_LABEL) {
      const compact = normalizeSearchText(password).replace(/[^a-z0-9]/g, '');
      const parts = normalizeSearchText(context.name)
        .split(' ')
        .filter((part) => part.length >= 5);
      if (parts.some((part) => compact.includes(part))) return 'A senha não pode conter o seu nome.';
    }
    return null;
  }
}
