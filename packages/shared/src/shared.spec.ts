import { describe, expect, it } from 'vitest';
import {
  buildQrPayload,
  changePasswordRequestSchema,
  emailSchema,
  encodeCrockford,
  estimatePasswordStrength,
  inviteAcceptRequestSchema,
  formatPhone,
  formatShortCode,
  formatShortCodePartial,
  importMappingSchema,
  initials,
  listCustomersQuerySchema,
  loginRequestSchema,
  looksLikeNativeQr,
  maskEmail,
  normalizeKey,
  normalizeSearchText,
  normalizeShortCode,
  pageQuerySchema,
  parseNativeQr,
  parseShortCode,
  phoneInputSchema,
  setImportMappingRequestSchema,
  updateEventRequestSchema,
  validateTicketRequestSchema,
  validateTicketResponseSchema,
} from './index.js';

const TOKEN = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const UUID = '0193a5b4-7c1e-7f3a-9d2b-4e5f6a7b8c9d';

describe('QR nativo', () => {
  it('codifica Base32 Crockford', () => {
    expect(encodeCrockford(new Uint8Array(5), 8)).toBe('00000000');
    expect(encodeCrockford(new Uint8Array([0xff, 0xff, 0xff, 0xff, 0xff]), 8)).toBe('ZZZZZZZZ');
    expect(encodeCrockford(new Uint8Array([0x08, 0x42, 0x10, 0x84, 0x21]), 8)).toBe('11111111');
    // 20 bytes = 160 bits = 32 caracteres; 7 bytes bastam para 10 caracteres (50 bits)
    expect(encodeCrockford(new Uint8Array(20).fill(0xab), 32)).toHaveLength(32);
    expect(encodeCrockford(new Uint8Array(7).fill(0xab), 10)).toHaveLength(10);
    expect(() => encodeCrockford(new Uint8Array(2), 10)).toThrow(RangeError);
  });

  it('monta e interpreta o conteúdo do QR', () => {
    const payload = buildQrPayload(TOKEN);
    expect(payload).toBe(`CRD1:${TOKEN}`);
    expect(payload).toMatch(/^[0-9A-Z:]+$/); // modo alfanumérico do QR
    expect(parseNativeQr(payload)).toBe(TOKEN);
    expect(parseNativeQr(`  crd1:${TOKEN.toLowerCase()} `)).toBe(TOKEN);
    expect(() => buildQrPayload('curto')).toThrow();
  });

  it('rejeita conteúdo adulterado ou externo', () => {
    expect(parseNativeQr(`CRD1:${TOKEN.slice(1)}`)).toBeNull(); // tamanho errado
    expect(parseNativeQr(`CRD1:${TOKEN.slice(0, 31)}I`)).toBeNull(); // caractere fora do alfabeto
    expect(parseNativeQr(`CRD2:${TOKEN}`)).toBeNull();
    expect(parseNativeQr('https://exemplo.com/ingresso/123')).toBeNull();
    expect(looksLikeNativeQr('crd1:xyz')).toBe(true);
    expect(looksLikeNativeQr('https://exemplo.com')).toBe(false);
  });

  it('normaliza e formata o código curto', () => {
    expect(normalizeShortCode(' abcde-fghjk ')).toBe('ABCDEFGHJK');
    expect(normalizeShortCode('O0IL1')).toBe('00111');
    expect(parseShortCode('7k2m9-qxd4t')).toBe('7K2M9QXD4T');
    expect(parseShortCode('7K2M9')).toBeNull();
    expect(parseShortCode('7K2M9-QXD4U')).toBeNull(); // U não pertence ao alfabeto
    expect(formatShortCode('7K2M9QXD4T')).toBe('7K2M9-QXD4T');
    expect(formatShortCodePartial('7k2m')).toBe('7K2M');
    expect(formatShortCodePartial('7k2m9q')).toBe('7K2M9-Q');
    expect(formatShortCodePartial('7k2m9qxd4t999')).toBe('7K2M9-QXD4T');
  });
});

describe('texto', () => {
  it('normaliza para busca sem acentos', () => {
    expect(normalizeSearchText('  José   da Conceição ')).toBe('jose da conceicao');
    expect(normalizeKey('Nº do Pedido / Fatura')).toBe('no do pedido fatura');
    expect(normalizeKey('CPF/CNPJ')).toBe('cpf cnpj');
  });

  it('mascara e-mails', () => {
    expect(maskEmail('maria.silva@exemplo.com.br')).toBe('m***a@e***.com.br');
    expect(maskEmail('ab@x.io')).toBe('a*@*.io');
    expect(maskEmail('maria.silva@exemplo.com.br')).not.toContain('silva');
  });

  it('formata telefone e iniciais', () => {
    expect(formatPhone('11912345678')).toBe('(11) 91234-5678');
    expect(formatPhone('5511912345678')).toBe('(11) 91234-5678');
    expect(formatPhone('1132345678')).toBe('(11) 3234-5678');
    expect(initials('Maria da Silva')).toBe('MS');
    expect(initials('Acme')).toBe('A');
    expect(initials('   ')).toBe('?');
  });
});

describe('campos', () => {
  it('normaliza e valida e-mail', () => {
    expect(emailSchema.parse('  Maria@Exemplo.COM ')).toBe('maria@exemplo.com');
    expect(emailSchema.safeParse('maria@').success).toBe(false);
    expect(emailSchema.safeParse('').success).toBe(false);
  });

  it('normaliza telefone opcional', () => {
    expect(phoneInputSchema.parse('(11) 91234-5678')).toBe('11912345678');
    expect(phoneInputSchema.parse('')).toBeNull();
    expect(phoneInputSchema.safeParse('1234').success).toBe(false);
  });

  it('estima a força da senha', () => {
    expect(estimatePasswordStrength('abc')).toBe(0);
    expect(estimatePasswordStrength('aaaaaaaa')).toBe(1);
    expect(estimatePasswordStrength('1234567890')).toBe(1);
    expect(estimatePasswordStrength('Tr0ub4dor&3-cavalo')).toBe(4);
  });
});

describe('contratos de autenticação', () => {
  it('login exige identificador e senha', () => {
    expect(loginRequestSchema.safeParse({ identifier: ' 529.982.247-25 ', password: 'x' }).success).toBe(true);
    expect(loginRequestSchema.safeParse({ identifier: '', password: 'x' }).success).toBe(false);
    expect(loginRequestSchema.safeParse({ identifier: 'a@b.co' }).success).toBe(false);
  });

  it('aceite do convite exige senhas iguais', () => {
    const base = { token: 'x'.repeat(43), password: 'uma-senha-boa', passwordConfirmation: 'uma-senha-boa' };
    expect(inviteAcceptRequestSchema.safeParse(base).success).toBe(true);
    expect(inviteAcceptRequestSchema.safeParse({ ...base, token: 'curto' }).success).toBe(false);
    const mismatch = inviteAcceptRequestSchema.safeParse({ ...base, passwordConfirmation: 'outra' });
    expect(mismatch.success).toBe(false);
    if (!mismatch.success) expect(mismatch.error.issues[0]?.path).toEqual(['passwordConfirmation']);
  });

  it('troca de senha exige senha nova diferente', () => {
    const same = changePasswordRequestSchema.safeParse({
      currentPassword: 'senha-atual-1',
      newPassword: 'senha-atual-1',
      newPasswordConfirmation: 'senha-atual-1',
    });
    expect(same.success).toBe(false);
  });
});

describe('contrato de validação de ingresso', () => {
  it('aceita os três métodos e rejeita mistura', () => {
    expect(validateTicketRequestSchema.safeParse({ method: 'QR', payload: `CRD1:${TOKEN}`, requestId: UUID }).success).toBe(true);
    expect(validateTicketRequestSchema.safeParse({ method: 'CODE', code: '7k2m9-qxd4t', requestId: UUID }).success).toBe(true);
    expect(validateTicketRequestSchema.safeParse({ method: 'MANUAL', ticketId: UUID, requestId: UUID }).success).toBe(true);
    expect(validateTicketRequestSchema.safeParse({ method: 'MANUAL', payload: 'x', requestId: UUID }).success).toBe(false);
    expect(validateTicketRequestSchema.safeParse({ method: 'QR', payload: 'x' }).success).toBe(false); // sem requestId
    expect(validateTicketRequestSchema.safeParse({ method: 'QR', payload: 'x'.repeat(513), requestId: UUID }).success).toBe(false);
  });

  it('a resposta é uma união discriminada por outcome', () => {
    const invalid = validateTicketResponseSchema.parse({
      outcome: 'INVALID',
      reason: 'NOT_FOUND',
      message: 'Ingresso não encontrado.',
      ticket: null,
    });
    expect(invalid.outcome).toBe('INVALID');
    expect(validateTicketResponseSchema.safeParse({ outcome: 'VALID' }).success).toBe(false);
  });
});

describe('contratos de listagem e importação', () => {
  it('paginação converte e aplica padrões', () => {
    expect(pageQuerySchema.parse({})).toEqual({ page: 1, pageSize: 20 });
    expect(pageQuerySchema.parse({ page: '3', pageSize: '50' })).toEqual({ page: 3, pageSize: 50 });
    expect(pageQuerySchema.safeParse({ pageSize: '500' }).success).toBe(false);
  });

  it('filtros de clientes convertem booleano e descartam busca vazia', () => {
    const parsed = listCustomersQuerySchema.parse({ needsReview: 'false', search: '   ' });
    expect(parsed.needsReview).toBe(false);
    expect(parsed.search).toBeUndefined();
    expect(parsed.sort).toBe('name');
  });

  it('mapeamento de importação proíbe coluna repetida e exige documento no modo TICKETS', () => {
    expect(importMappingSchema.safeParse({ document: 2 }).success).toBe(true);
    expect(importMappingSchema.safeParse({ document: 1, name: 1 }).success).toBe(false);
    const request = setImportMappingRequestSchema.parse({ mapping: { document: 1, name: 0, email: null } });
    expect(request.options).toEqual({
      mode: 'TICKETS',
      source: 'SPREADSHEET',
      defaultOrigin: 'SALE',
      createMissing: false,
      updateExisting: true,
      allowHolderChange: false,
      headerRow: 1,
    });
    expect(setImportMappingRequestSchema.safeParse({ mapping: { name: 0 } }).success).toBe(false);
  });

  it('modo ENRICH cruza por CPF, e-mail ou nome', () => {
    const enrich = (mapping: Record<string, number>) =>
      setImportMappingRequestSchema.safeParse({ mapping, options: { mode: 'ENRICH', source: 'TYPEFORM' } }).success;
    expect(enrich({ email: 0, company: 1 })).toBe(true);
    expect(enrich({ name: 0 })).toBe(true);
    expect(enrich({ company: 1, jobTitle: 2 })).toBe(false);
  });

  it('evento não pode terminar antes de começar', () => {
    const invalid = updateEventRequestSchema.safeParse({
      startsAt: '2026-12-01T12:00:00.000Z',
      endsAt: '2026-12-01T10:00:00.000Z',
    });
    expect(invalid.success).toBe(false);
    expect(updateEventRequestSchema.safeParse({}).success).toBe(false);
  });
});
