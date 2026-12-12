import { deriveDisplayName, normalizeKey, normalizeSearchText } from '@credenciador/shared';
import type { Prisma } from '../../../generated/prisma/client.js';
import type { CliContext } from '../../context.js';
import { generateCnpj, generateCpf, seededRandom, type RandomFn } from '../../document-generator.js';
import { COMPANY_NAMES, FIRST_NAMES, LAST_NAMES } from '../demo-names.js';
import { MIN_PASSWORD_LENGTH } from './context.js';
import {
  log,
  TEST_EMAIL_DOMAIN,
  TEST_LABEL_PREFIX,
  TEST_NAME_PREFIX,
  TEST_TEAM_NAME,
  TEST_TICKET_PREFIX,
} from './marks.js';

export const TEST_PARTICIPANTS = 40;

export interface SeedTestDataResult {
  staffCreated: number;
  staffExisting: number;
  participantsCreated: number;
  participantsExisting: number;
  productsCreated: number;
  milestonesCreated: number;
  /** Já havia marcos reais: vendas de teste contam na meta real até a limpeza. */
  realMilestonesPresent: boolean;
  scheduleCreated: number;
  logins: { name: string; roles: string[]; email: string; cpf: string | null; whatsapp: string | null }[];
}

export interface StaffSpec {
  key: string;
  name: string;
  roles: ('ADMIN' | 'LEADER' | 'CASHIER' | 'SELLER' | 'CREDENTIALER')[];
  seller?: boolean;
}

export const STAFF: StaffSpec[] = [
  { key: 'admin', name: 'Teste Admin', roles: ['ADMIN'] },
  { key: 'lider', name: 'Teste Líder', roles: ['LEADER'] },
  { key: 'caixa', name: 'Teste Caixa', roles: ['CASHIER'] },
  { key: 'vendedor1', name: 'Teste Vendedor 1', roles: ['SELLER'], seller: true },
  { key: 'vendedor2', name: 'Teste Vendedor 2', roles: ['SELLER'], seller: true },
  { key: 'vendedor3', name: 'Teste Vendedor 3', roles: ['SELLER'], seller: true },
  { key: 'credenciador1', name: 'Teste Credenciador 1', roles: ['CREDENTIALER'] },
  { key: 'credenciador2', name: 'Teste Credenciador 2', roles: ['CREDENTIALER'] },
  { key: 'vendedor.credenciador', name: 'Teste Vendedor Credenciador', roles: ['SELLER', 'CREDENTIALER'], seller: true },
];

const pick = <T>(items: readonly T[], random: RandomFn): T => items[Math.floor(random() * items.length)] as T;

/**
 * Dados de teste REMOVÍVEIS no evento padrão (docs: CLI `test-data`). Roda em produção de propósito, só com
 * --confirm. Idempotente (reaproveita o que já existe pela marca). Não cria pedidos nem check-ins.
 */
export async function seedTestData(ctx: CliContext, password: string): Promise<SeedTestDataResult> {
  const { prisma, passwords, tickets: tokens, audit } = ctx;
  if (password.length < MIN_PASSWORD_LENGTH) {
    throw new Error(`TEST_DATA_PASSWORD é obrigatória e precisa ter ao menos ${MIN_PASSWORD_LENGTH} caracteres.`);
  }
  const event = await prisma.event.findFirst({ where: { isDefault: true } });
  if (!event) throw new Error('Não há evento padrão: rode o bootstrap antes.');
  const passwordHash = await passwords.hash(password);
  const random = seededRandom(20_261_201);
  const now = new Date();

  const result = await prisma.$transaction(
    async (tx): Promise<SeedTestDataResult> => {
      // ── Documentos já usados (nunca colidir com dados reais) ───────────────────────────────────────
      const used = new Set<string>([
        ...(await tx.customer.findMany({ select: { document: true } })).map((c) => c.document),
        ...(await tx.user.findMany({ where: { cpf: { not: null } }, select: { cpf: true } })).map((u) => u.cpf as string),
      ]);
      const uniqueCpf = (): string => {
        for (;;) {
          const cpf = generateCpf(random);
          if (!used.has(cpf)) {
            used.add(cpf);
            return cpf;
          }
        }
      };

      // ── Equipe ─────────────────────────────────────────────────────────────────────────────────────
      const emailOf = (key: string): string => `${key}@${TEST_EMAIL_DOMAIN}`;
      const existingUsers = await tx.user.findMany({ where: { email: { in: STAFF.map((s) => emailOf(s.key)) } } });
      const byEmail = new Map(existingUsers.map((u) => [u.email?.toLowerCase(), u]));
      let staffCreated = 0;
      const resolved = new Map<string, (typeof existingUsers)[number]>();
      const ensureStaff = async (spec: StaffSpec, index: number, leaderId: string | null) => {
        const found = byEmail.get(emailOf(spec.key));
        if (found) {
          resolved.set(spec.key, found);
          return found;
        }
        const cpf = uniqueCpf();
        const created = await tx.user.create({
          data: {
            name: spec.name,
            displayName: deriveDisplayName(spec.name),
            roles: spec.roles,
            status: 'ACTIVE',
            email: emailOf(spec.key),
            cpf,
            whatsapp: `55119999900${(index + 1).toString().padStart(2, '0')}`,
            passwordHash,
            mustChangePassword: false,
            passwordChangedAt: now,
            ...(spec.seller || spec.roles.includes('LEADER') ? { teamName: TEST_TEAM_NAME } : {}),
            ...(spec.seller ? { leaderId } : {}),
          },
        });
        staffCreated += 1;
        resolved.set(spec.key, created);
        return created;
      };
      const leader = await ensureStaff(STAFF[1] as StaffSpec, 1, null);
      for (const [index, spec] of STAFF.entries()) {
        if (spec.key !== 'lider') await ensureStaff(spec, index, leader.id);
      }

      // ── Categorias VIP/Gold/Silver (usa as existentes; cria com a marca se faltar) ─────────────────
      const categories = await tx.ticketCategory.findMany({ where: { eventId: event.id } });
      const categoryId = new Map(categories.map((c) => [c.nameKey, c.id]));
      for (const name of ['VIP', 'Gold', 'Silver']) {
        if (categoryId.has(normalizeKey(name))) continue;
        const label = `${TEST_LABEL_PREFIX}${name}`;
        const created = await tx.ticketCategory.upsert({
          where: { eventId_nameKey: { eventId: event.id, nameKey: normalizeKey(label) } },
          create: { eventId: event.id, name: label, nameKey: normalizeKey(label) },
          update: {},
        });
        categoryId.set(normalizeKey(name), created.id);
      }

      // ── Participantes com ingresso PENDING e QR externo TESTE-NNNN ─────────────────────────────────
      const existingCodes = new Set(
        (
          await tx.ticket.findMany({
            where: { eventId: event.id, externalTicketId: { startsWith: TEST_TICKET_PREFIX } },
            select: { externalTicketId: true },
          })
        ).map((t) => t.externalTicketId),
      );
      const newTickets: string[] = [];
      for (let i = 1; i <= TEST_PARTICIPANTS; i++) {
        const code = `${TEST_TICKET_PREFIX}${i.toString().padStart(4, '0')}`;
        // Sorteios consumidos mesmo quando o item já existe (a sequência fica estável entre execuções).
        const name = `${TEST_NAME_PREFIX}${pick(FIRST_NAMES, random)} ${pick(LAST_NAMES, random)}`;
        const company = pick(COMPANY_NAMES, random);
        const jobTitle = pick(['Diretor(a)', 'Sócio(a)', 'Gerente', 'Fundador(a)'], random);
        const revenueRange = pick(['Até R$ 500 mil', 'R$ 500 mil a R$ 2 milhões', 'Acima de R$ 2 milhões'], random);
        const employeeCount = pick(['1 a 10', '11 a 50', '51 a 200'], random);
        const companyDocument = generateCnpj({ random });
        if (existingCodes.has(code)) continue;
        const document = uniqueCpf();
        const phone = `1199999${(1000 + i).toString()}`;
        const customer = await tx.customer.create({
          data: {
            document,
            documentType: 'CPF',
            name,
            nameSearch: normalizeSearchText(name),
            email: `participante${i.toString().padStart(2, '0')}@${TEST_EMAIL_DOMAIN}`,
            phone,
            phoneOriginal: phone,
            company,
            companySearch: normalizeSearchText(company),
            jobTitle,
            revenueRange,
            employeeCount,
            companyDocument,
            enrichedAt: now,
          },
        });
        const tier = i % 6 === 0 ? 'VIP' : i % 3 === 0 ? 'Gold' : 'Silver';
        const ticket = await tx.ticket.create({
          data: {
            eventId: event.id,
            customerId: customer.id,
            categoryId: categoryId.get(normalizeKey(tier)),
            source: 'EDUZZ',
            origin: i % 8 === 0 ? 'COURTESY' : 'SALE',
            externalOrderId: `TESTE-PED-${i.toString().padStart(4, '0')}`,
            externalTicketId: code,
          },
        });
        newTickets.push(ticket.id);
      }
      await tokens.issueForNewTickets(tx, newTickets);

      // ── Produtos ───────────────────────────────────────────────────────────────────────────────────
      const productSpecs: Prisma.ProductUncheckedCreateInput[] = [
        {
          eventId: event.id,
          name: `${TEST_LABEL_PREFIX}Produto A`,
          cashPriceCents: 100_000,
          installmentPriceCents: 120_000,
          maxInstallments: 10,
          deliverables: ['Entregável de teste 1', 'Entregável de teste 2'],
          seats: 30,
          sortOrder: 901,
        },
        {
          eventId: event.id,
          name: `${TEST_LABEL_PREFIX}Produto B`,
          cashPriceCents: 300_000,
          installmentPriceCents: 360_000,
          maxInstallments: 12,
          deliverables: ['Entregável de teste 3'],
          seats: 20,
          sortOrder: 902,
        },
      ];
      let productsCreated = 0;
      for (const spec of productSpecs) {
        const exists = await tx.product.findUnique({ where: { eventId_name: { eventId: event.id, name: spec.name } } });
        if (!exists) {
          await tx.product.create({ data: spec });
          productsCreated += 1;
        }
      }

      // ── Marcos: só se o evento não tiver nenhum ────────────────────────────────────────────────────
      const milestones = await tx.goalMilestone.findMany({ where: { eventId: event.id }, select: { prize: true } });
      const realMilestonesPresent = milestones.some((m) => !m.prize.startsWith(TEST_LABEL_PREFIX));
      let milestonesCreated = 0;
      if (milestones.length === 0) {
        const amounts = [200_000, 500_000, 1_000_000, 2_000_000];
        await tx.goalMilestone.createMany({
          data: amounts.map((amountCents, i) => ({
            eventId: event.id,
            amountCents,
            prize: `${TEST_LABEL_PREFIX}Marco ${i + 1}`,
            sortOrder: i + 1,
          })),
        });
        milestonesCreated = amounts.length;
      }

      // ── Cronograma (dias 20 e 21/11/2026 se o evento não definir os dias) ──────────────────────────
      const days = event.days.length >= 2 ? event.days : [new Date('2026-11-20T00:00:00Z'), new Date('2026-11-21T00:00:00Z')];
      const scheduleSpecs = [
        { day: days[0] as Date, startTime: '09:00', endTime: '10:00', title: `${TEST_LABEL_PREFIX}Abertura`, sortOrder: 901 },
        { day: days[0] as Date, startTime: '14:00', endTime: '15:30', title: `${TEST_LABEL_PREFIX}Palestra principal`, sortOrder: 902 },
        { day: days[1] as Date, startTime: '10:00', endTime: '11:30', title: `${TEST_LABEL_PREFIX}Painel`, sortOrder: 903 },
        { day: days[1] as Date, startTime: '17:00', endTime: null, title: `${TEST_LABEL_PREFIX}Encerramento`, sortOrder: 904 },
      ];
      let scheduleCreated = 0;
      for (const spec of scheduleSpecs) {
        const exists = await tx.scheduleItem.findFirst({ where: { eventId: event.id, title: spec.title } });
        if (exists) continue;
        await tx.scheduleItem.create({ data: { eventId: event.id, ...spec } });
        scheduleCreated += 1;
      }

      const participantsCreated = newTickets.length;
      const created = staffCreated + participantsCreated + productsCreated + milestonesCreated + scheduleCreated;
      if (created > 0) {
        await audit.record(
          {
            action: 'user.batch_imported',
            outcome: 'SUCCESS',
            actor: { label: 'CLI test-data' },
            entityType: 'user',
            eventId: event.id,
            metadata: { source: 'test-data', operation: 'seed', staffCreated, participantsCreated },
          },
          tx,
        );
      }
      return {
        staffCreated,
        staffExisting: STAFF.length - staffCreated,
        participantsCreated,
        participantsExisting: TEST_PARTICIPANTS - participantsCreated,
        productsCreated,
        milestonesCreated,
        realMilestonesPresent,
        scheduleCreated,
        logins: STAFF.map((spec) => {
          const user = resolved.get(spec.key);
          return {
            name: spec.name,
            roles: spec.roles,
            email: emailOf(spec.key),
            cpf: user?.cpf ?? null,
            whatsapp: user?.whatsapp ?? null,
          };
        }),
      };
    },
    { timeout: 180_000, maxWait: 30_000 },
  );

  log(
    `equipe: ${result.staffCreated} criada(s), ${result.staffExisting} já existia(m); participantes: ${result.participantsCreated} criado(s), ${result.participantsExisting} já existia(m); produtos: ${result.productsCreated}; marcos: ${result.milestonesCreated}; cronograma: ${result.scheduleCreated}.`,
  );
  if (result.realMilestonesPresent) {
    log('AVISO: o evento já tem marcos reais; vendas de teste contam na meta real até a limpeza (remove).');
  }
  log('contas de teste (senha: TEST_DATA_PASSWORD; entram por e-mail, CPF ou WhatsApp):');
  for (const login of result.logins) {
    log(`  ${login.name} [${login.roles.join('+')}] e-mail ${login.email} | CPF ${login.cpf ?? '-'} | WhatsApp ${login.whatsapp ?? '-'}`);
  }
  log(`QR dos crachás de teste: o próprio texto ${TEST_TICKET_PREFIX}0001 ... ${TEST_TICKET_PREFIX}${TEST_PARTICIPANTS.toString().padStart(4, '0')}.`);
  return result;
}
