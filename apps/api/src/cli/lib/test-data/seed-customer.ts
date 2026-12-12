import { generateCnpj, generateCpf } from '../../document-generator.js';
import { normalizeKey, normalizeSearchText } from '@credenciador/shared';
import type { CliContext } from '../../context.js';
import { log, TEST_EMAIL_DOMAIN, TEST_NAME_PREFIX, TEST_TICKET_PREFIX } from './marks.js';

export interface SeedTestCustomerResult {
  created: boolean;
  ticketCode: string;
  category: string | null;
}

/** Código do ingresso do cliente de teste avulso (fora da numeração TESTE-NNNN do seed completo). */
export const TEST_CUSTOMER_TICKET_CODE = `${TEST_TICKET_PREFIX}CLIENTE-0001`;
const NAME = `${TEST_NAME_PREFIX}Cliente Mirante`;
const EMAIL = `cliente01@${TEST_EMAIL_DOMAIN}`;
const PHONE = '11999990001';

/**
 * UM participante de teste com ingresso (para testar venda e credenciamento com a equipe real). Leva as marcas do
 * test-data (nome "Teste ", e-mail @teste.mirante.local, código TESTE-): sai no `test-data remove` e no reset para o
 * evento real. Idempotente: se já existe, não cria outro.
 */
export async function seedTestCustomer(ctx: CliContext): Promise<SeedTestCustomerResult> {
  const { prisma, tickets: tokens } = ctx;
  const result = await prisma.$transaction(async (tx) => {
    const event = await tx.event.findFirstOrThrow({ where: { isDefault: true } });
    const existing = await tx.ticket.findFirst({
      where: { eventId: event.id, externalTicketId: TEST_CUSTOMER_TICKET_CODE },
      include: { category: true },
    });
    if (existing) return { created: false, ticketCode: TEST_CUSTOMER_TICKET_CODE, category: existing.category?.name ?? null };

    // Categoria real do evento (Gold, senão a primeira que existir); sem categoria, o ingresso fica sem.
    const categories = await tx.ticketCategory.findMany({ where: { eventId: event.id }, orderBy: { name: 'asc' } });
    const category = categories.find((c) => c.nameKey === normalizeKey('Gold')) ?? categories[0] ?? null;

    const used = new Set((await tx.customer.findMany({ select: { document: true } })).map((c) => c.document));
    let document = generateCpf();
    while (used.has(document)) document = generateCpf();

    const customer = await tx.customer.create({
      data: {
        document,
        documentType: 'CPF',
        name: NAME,
        nameSearch: normalizeSearchText(NAME),
        email: EMAIL,
        phone: PHONE,
        phoneOriginal: PHONE,
        company: 'Empresa Teste',
        companySearch: normalizeSearchText('Empresa Teste'),
        companyDocument: generateCnpj(),
        enrichedAt: new Date(),
      },
    });
    const ticket = await tx.ticket.create({
      data: {
        eventId: event.id,
        customerId: customer.id,
        categoryId: category?.id ?? null,
        source: 'EDUZZ',
        origin: 'SALE',
        externalOrderId: `${TEST_TICKET_PREFIX}PED-CLIENTE-0001`,
        externalTicketId: TEST_CUSTOMER_TICKET_CODE,
      },
    });
    await tokens.issueForNewTickets(tx, [ticket.id]);
    return { created: true, ticketCode: TEST_CUSTOMER_TICKET_CODE, category: category?.name ?? null };
  });
  log(
    result.created
      ? `cliente de teste criado (ingresso ${result.ticketCode}, categoria ${result.category ?? 'sem categoria'}).`
      : `cliente de teste já existia (ingresso ${result.ticketCode}); nada foi criado.`,
  );
  return result;
}
