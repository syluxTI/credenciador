/**
 * Marcas dos DADOS DE TESTE REMOVÍVEIS (CLI `test-data`). Tudo que o seed cria carrega uma destas marcas e o
 * `remove` só toca no que as tem (ou no que foi feito POR/COM o que as tem). Nunca altere sem rever o remove.
 */
import type { Prisma } from '../../../generated/prisma/client.js';

export const TEST_EMAIL_DOMAIN = 'teste.mirante.local';
export const TEST_NAME_PREFIX = 'Teste ';
export const TEST_LABEL_PREFIX = '[TESTE] ';
export const TEST_TICKET_PREFIX = 'TESTE-';
export const TEST_TEAM_NAME = 'Teste';

/** Equipe e participantes de teste: e-mail do domínio de teste E nome começando com "Teste ". */
export const testUserWhere: Prisma.UserWhereInput = {
  email: { endsWith: `@${TEST_EMAIL_DOMAIN}`, mode: 'insensitive' },
  name: { startsWith: TEST_NAME_PREFIX },
};
export const testCustomerWhere: Prisma.CustomerWhereInput = {
  email: { endsWith: `@${TEST_EMAIL_DOMAIN}`, mode: 'insensitive' },
  name: { startsWith: TEST_NAME_PREFIX },
};

export const log = (message: string): void => console.log(`[test-data] ${message}`);
