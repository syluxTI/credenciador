import { randomUUID } from 'node:crypto';
import { normalizeKey, normalizeSearchText, todayInTimezone } from '@credenciador/shared';
import { OrderFormTokenService } from '../../core/order-form-token/order-form-token.service.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { CryptoService } from '../../infra/crypto/crypto.service.js';
import type { CliContext } from '../context.js';
import { generateCnpj, generateCpf, seededRandom, type RandomFn } from '../document-generator.js';
import { ensureAdmin, ensureDefaultEvent, ensureMessageTemplates } from './bootstrap.js';
import { COMPANY_NAMES, FIRST_NAMES, LAST_NAMES } from './demo-names.js';

const log = (message: string): void => console.log(`[seed-demo] ${message}`);

export const DEMO_EMAIL_DOMAIN = 'demo.mirante.local';
const MARKER_EMAIL = `admin@${DEMO_EMAIL_DOMAIN}`;
const MINUTE_MS = 60_000;
const HOUR_MS = 3_600_000;

/** PNG 1x1 (comprovante fictício dos pagamentos de demonstração). */
const RECEIPT_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

export interface SeedDemoResult {
  skipped: boolean;
  staff: number;
  participants: number;
  checkedIn: number;
  orders: number;
}

const pick = <T>(items: readonly T[], random: RandomFn): T => items[Math.floor(random() * items.length)] as T;
const slug = (value: string): string => normalizeKey(value).replace(/\s+/g, '.');

/**
 * Dados de demonstração do Mirante (SOMENTE local; exige SEED_DEMO=true): equipe nos 5 perfis, participantes
 * VIP/Gold/Silver, produtos "Demonstração" sem logo, marcos FICTÍCIOS, check-ins e pedidos em vários status.
 * Nenhum valor, prêmio, folha ou comissão real entra aqui (repositório público). Idempotente (marcador) e
 * determinístico (PRNG com seed fixa); tudo em UMA transação.
 */
export async function runSeedDemo(ctx: CliContext): Promise<SeedDemoResult> {
  const { env, prisma, passwords, tickets: tokens } = ctx;
  const empty: SeedDemoResult = { skipped: true, staff: 0, participants: 0, checkedIn: 0, orders: 0 };
  if (!env.SEED_DEMO || ctx.config.isProduction) {
    log('ignorado: exige SEED_DEMO=true e APP_ENV diferente de production.');
    return empty;
  }
  if (await prisma.user.findFirst({ where: { email: MARKER_EMAIL } })) {
    log('dados de demonstração do Mirante já existem; nada a fazer.');
    return empty;
  }

  const { event: ensured } = await ensureDefaultEvent(ctx);
  const event = ensured ?? (await prisma.event.findFirst({ where: { isDefault: true } }));
  if (!event) throw new Error('Defina EVENT_NAME (ou rode o bootstrap) antes do seed de demonstração.');
  await ensureAdmin(ctx);
  await ensureMessageTemplates(ctx);

  const random = seededRandom(20_261_117);
  const now = Date.now();
  const passwordHash = await (async () => {
    passwords.validatePolicy(env.SEED_DEMO_PASSWORD);
    return passwords.hash(env.SEED_DEMO_PASSWORD);
  })();
  const formTokens = new OrderFormTokenService(new CryptoService(ctx.config), ctx.config);

  const result = await prisma.$transaction(
    async (tx) => {
      // ── Evento: só completa o que estiver vazio (nunca sobrescreve o que o admin configurou) ──────────
      const days = event.days.length > 0 ? event.days : [new Date('2026-11-20T00:00:00Z'), new Date('2026-11-21T00:00:00Z')];
      await tx.event.update({
        where: { id: event.id },
        data: {
          ...(event.days.length === 0 ? { days } : {}),
          ...(event.goalWindowStart ? {} : { goalWindowStart: days[0] }),
          ...(event.goalWindowEnd ? {} : { goalWindowEnd: new Date('2026-11-30T00:00:00Z') }),
          ...(event.capacity === null ? { capacity: 2000 } : {}),
          ...(event.expectedAttendance === null ? { expectedAttendance: 1500 } : {}),
          ...(event.cashierLocation === null ? { cashierLocation: 'Balcão do caixa (demonstração)' } : {}),
        },
      });
      const today = todayInTimezone(event.timezone, new Date(now));
      const todayDate = new Date(`${today}T00:00:00.000Z`);

      // ── Equipe nos 5 perfis ─────────────────────────────────────────────────────────────────────────
      const admin = await tx.user.findFirstOrThrow({ where: { roles: { has: 'ADMIN' }, status: 'ACTIVE' }, orderBy: { createdAt: 'asc' } });
      const usedDocuments = new Set<string>((await tx.customer.findMany({ select: { document: true } })).map((c) => c.document));
      const usedCpfs = new Set<string>((await tx.user.findMany({ where: { cpf: { not: null } }, select: { cpf: true } })).map((u) => u.cpf as string));
      const uniqueCpf = (): string => {
        for (;;) {
          const cpf = generateCpf(random);
          if (!usedCpfs.has(cpf) && !usedDocuments.has(cpf)) {
            usedCpfs.add(cpf);
            return cpf;
          }
        }
      };
      let phoneSeq = 0;
      const nextWhatsapp = (): string => `5511${(900_000_000 + 40_000 + (phoneSeq += 1)).toString()}`;
      const person = (name: string, roles: Prisma.UserCreateManyInput['roles'], extra: Partial<Prisma.UserCreateManyInput> = {}): Prisma.UserCreateManyInput => {
        const [first, ...rest] = name.split(' ');
        const last = rest[rest.length - 1];
        return {
          name,
          displayName: last ? `${first} ${last.charAt(0)}.` : (first as string),
          roles,
          status: 'ACTIVE',
          cpf: uniqueCpf(),
          whatsapp: nextWhatsapp(),
          email: `${slug(name)}@${DEMO_EMAIL_DOMAIN}`,
          passwordHash,
          passwordChangedAt: new Date(now - 24 * HOUR_MS),
          lastLoginAt: new Date(now - 2 * HOUR_MS),
          createdById: admin.id,
          ...extra,
        };
      };
      const [leaderRow] = await tx.user.createManyAndReturn({
        data: [person('Lívia Castelo', ['LEADER'], { teamName: 'Time Aurora' })],
      });
      const leader = leaderRow as NonNullable<typeof leaderRow>;
      const team = await tx.user.createManyAndReturn({
        data: [
          person('Admin Demonstração', ['ADMIN'], { email: MARKER_EMAIL }),
          person('Pedro Lacerda', ['SELLER'], { teamName: 'Time Aurora', leaderId: leader.id }),
          person('Marina Tavares', ['SELLER'], { teamName: 'Time Aurora', leaderId: leader.id }),
          person('Diego Nogueira', ['SELLER'], { teamName: 'Time Aurora', leaderId: leader.id }),
          person('Cláudia Mendes', ['CASHIER']),
          person('Rafael Duarte', ['CREDENTIALER']),
          person('Bianca Ferraz', ['CREDENTIALER']),
          person('Thiago Barros', ['SELLER', 'CREDENTIALER'], { teamName: 'Time Aurora', leaderId: leader.id }),
          person('Convidado Demonstração', ['SELLER'], { status: 'INVITED', passwordHash: null, lastLoginAt: null, passwordChangedAt: null }),
        ],
      });
      const [, pedro, marina, diego, caixa, rafael, bianca, thiago] = team;
      const sellers = [pedro, marina, diego, thiago] as NonNullable<typeof pedro>[];
      const operators = [rafael, bianca, thiago, admin] as NonNullable<typeof rafael>[];
      const cashier = caixa as NonNullable<typeof caixa>;

      // ── Categorias (selo VIP, Gold, Silver) ─────────────────────────────────────────────────────────
      const existingCategories = await tx.ticketCategory.findMany({ where: { eventId: event.id } });
      const categoryId = new Map(existingCategories.map((c) => [c.nameKey, c.id]));
      for (const name of ['VIP', 'Gold', 'Silver']) {
        if (!categoryId.has(normalizeKey(name))) {
          const created = await tx.ticketCategory.create({ data: { eventId: event.id, name, nameKey: normalizeKey(name) } });
          categoryId.set(created.nameKey, created.id);
        }
      }

      // ── Participantes (48) com ingresso: 6 cortesias ────────────────────────────────────────────────
      const TOTAL = 48;
      const customerRows: Prisma.CustomerCreateManyInput[] = [];
      for (let i = 0; i < TOTAL; i++) {
        let document: string;
        do {
          document = generateCpf(random);
        } while (usedDocuments.has(document));
        usedDocuments.add(document);
        const name = `${pick(FIRST_NAMES, random)} ${pick(LAST_NAMES, random)} ${pick(LAST_NAMES, random)}`;
        const company = pick(COMPANY_NAMES, random);
        const phone = `11${(900_000_000 + 200_000 + i).toString()}`;
        customerRows.push({
          document,
          documentType: 'CPF',
          name,
          nameSearch: normalizeSearchText(name),
          email: `${slug(name.split(' ').slice(0, 2).join(' '))}${i}@exemplo.com.br`.toLowerCase(),
          phone,
          phoneOriginal: phone,
          company,
          companySearch: normalizeSearchText(company),
          jobTitle: pick(['Diretor(a)', 'Sócio(a)', 'Gerente', 'Fundador(a)'], random),
          revenueRange: pick(['Faixa demonstração A', 'Faixa demonstração B', 'Faixa demonstração C'], random),
          employeeCount: pick(['1 a 10', '11 a 50', '51 a 200'], random),
          companyDocument: generateCnpj({ random }),
          enrichedAt: new Date(now - 30 * HOUR_MS),
        });
      }
      const customers = await tx.customer.createManyAndReturn({ data: customerRows });
      const tierFor = (i: number): string => (i % 6 === 0 ? 'VIP' : i % 3 === 0 ? 'Gold' : 'Silver');
      const ticketRows = customers.map((customer, i): Prisma.TicketCreateManyInput => {
        const eduzz = i % 4 !== 0;
        return {
          eventId: event.id,
          customerId: customer.id,
          categoryId: categoryId.get(normalizeKey(tierFor(i))),
          source: eduzz ? 'EDUZZ' : 'TYPEFORM',
          origin: i % 8 === 7 ? 'COURTESY' : 'SALE',
          externalOrderId: `DEMO-${5000 + i}`,
          externalTicketId: eduzz ? `DEMO-TKT-${(i + 1).toString().padStart(5, '0')}` : null,
        };
      });
      const createdTickets = await tx.ticket.createManyAndReturn({ data: ticketRows });
      await tokens.issueForNewTickets(tx, createdTickets.map((t) => t.id));

      // ── Check-ins de hoje (ativos) ──────────────────────────────────────────────────────────────────
      const checkedTickets = createdTickets.slice(0, 18);
      const validations: Prisma.TicketValidationCreateManyInput[] = [];
      for (const [i, ticket] of checkedTickets.entries()) {
        const at = new Date(now - (10 + i * 7) * MINUTE_MS);
        await tx.ticket.update({ where: { id: ticket.id }, data: { status: 'VALIDATED', validatedAt: at } });
        validations.push({
          ticketId: ticket.id,
          eventId: event.id,
          eventDay: todayDate,
          validatedById: (operators[i % operators.length] as NonNullable<typeof rafael>).id,
          outcome: 'APPROVED',
          method: ticket.externalTicketId ? 'QR_EXTERNAL' : 'MANUAL_SEARCH',
          requestId: randomUUID(),
          createdAt: at,
          userAgent: 'Demonstração',
        });
      }
      await tx.ticketValidation.createMany({ data: validations });

      // ── Cardápio fictício (sem logo) e marcos FICTÍCIOS ─────────────────────────────────────────────
      const [alfa, beta, gama] = await tx.product.createManyAndReturn({
        data: [
          { eventId: event.id, name: 'Demonstração Alfa', cashPriceCents: 100_000, installmentPriceCents: 120_000, maxInstallments: 10, listCashPriceCents: 130_000, deliverables: ['Item de demonstração 1', 'Item de demonstração 2'], seats: 40, validUntil: new Date(now + 6 * HOUR_MS), sortOrder: 1 },
          { eventId: event.id, name: 'Demonstração Beta', cashPriceCents: 200_000, installmentPriceCents: 240_000, maxInstallments: 12, deliverables: ['Item de demonstração 3'], seats: 25, sortOrder: 2 },
          { eventId: event.id, name: 'Demonstração Gama', cashPriceCents: 50_000, deliverables: ['Item de demonstração 4'], seats: null, sortOrder: 3 },
        ],
      });
      const products = [alfa, beta, gama] as NonNullable<typeof alfa>[];
      await tx.event.update({ where: { id: event.id }, data: { goalReferenceProductId: (alfa as NonNullable<typeof alfa>).id } });
      await tx.goalMilestone.createMany({
        data: [
          { eventId: event.id, amountCents: 1_000_000, prize: 'Prêmio de demonstração 1', sortOrder: 1 },
          { eventId: event.id, amountCents: 2_500_000, prize: 'Prêmio de demonstração 2', sortOrder: 2 },
          { eventId: event.id, amountCents: 5_000_000, prize: 'Prêmio de demonstração 3', sortOrder: 3 },
          { eventId: event.id, amountCents: 10_000_000, prize: 'Prêmio de demonstração 4', sortOrder: 4 },
        ],
      });

      // ── Pedidos em vários status ────────────────────────────────────────────────────────────────────
      const receiptSha = new CryptoService(ctx.config).sha256Hex(RECEIPT_PNG);
      const buildOrder = async (spec: {
        index: number;
        status: 'OPEN' | 'CLOSED' | 'FORM_FILLED' | 'PAID' | 'CONTRACT_SIGNED' | 'CANCELED';
        product: (typeof products)[number];
        seller: (typeof sellers)[number] | null;
        minutesAgo: number;
        condition?: 'CASH' | 'INSTALLMENTS';
      }): Promise<void> => {
        const customer = customers[spec.index] as NonNullable<(typeof customers)[number]>;
        const ticket = createdTickets[spec.index] as NonNullable<(typeof createdTickets)[number]>;
        const condition = spec.condition ?? 'CASH';
        const unit = condition === 'CASH' ? spec.product.cashPriceCents : (spec.product.installmentPriceCents ?? spec.product.cashPriceCents);
        const orderId = randomUUID();
        const opened = new Date(now - spec.minutesAgo * MINUTE_MS);
        const closedAt = spec.status === 'OPEN' ? null : new Date(opened.getTime() + 5 * MINUTE_MS);
        const paidAt = spec.status === 'PAID' || spec.status === 'CONTRACT_SIGNED' ? new Date(opened.getTime() + 25 * MINUTE_MS) : null;
        const issued = closedAt ? formTokens.issue(orderId) : null;
        const creator = spec.seller ?? cashier;
        await tx.order.create({
          data: {
            id: orderId,
            eventId: event.id,
            customerId: customer.id,
            ticketId: ticket.id,
            channel: spec.seller ? 'SELLER' : 'CASHIER',
            status: spec.status,
            sellerId: closedAt ? (spec.seller?.id ?? null) : null,
            createdById: creator.id,
            subtotalCents: unit,
            totalCents: unit,
            createdAt: opened,
            closedAt,
            formNonce: issued ? new Uint8Array(issued.nonce) : null,
            formTokenHash: issued?.tokenHash ?? null,
            formExpiresAt: closedAt ? new Date(closedAt.getTime() + 7 * 24 * 60 * MINUTE_MS) : null,
            formFilledAt: spec.status === 'FORM_FILLED' || paidAt ? new Date(opened.getTime() + 15 * MINUTE_MS) : null,
            paidAt,
            contractSignedAt: spec.status === 'CONTRACT_SIGNED' ? new Date(opened.getTime() + 40 * MINUTE_MS) : null,
            canceledAt: spec.status === 'CANCELED' ? new Date(opened.getTime() + 30 * MINUTE_MS) : null,
            cancelReason: spec.status === 'CANCELED' ? 'Cancelamento de demonstração' : null,
            items: { create: [{ productId: spec.product.id, condition, unitPriceCents: unit }] },
          },
        });
        if (spec.status === 'FORM_FILLED' || paidAt) {
          await tx.orderContractForm.create({
            data: {
              orderId,
              answers: {
                company: {
                  document: '11222333000181',
                  legalName: customer.company ?? 'Empresa de Demonstração Ltda',
                  address: {
                    zipCode: '01001000',
                    street: 'Rua de Demonstração',
                    number: '100',
                    complement: null,
                    district: 'Centro',
                    city: 'São Paulo',
                    state: 'SP',
                  },
                },
                representative: {
                  fullName: customer.name,
                  document: customer.document,
                  jobTitle: 'Diretor',
                  email: customer.email,
                  phone: customer.phone,
                },
                includesPartner: false,
                partner: null,
                acceptsTerms: true,
              },
            },
          });
        }
        if (paidAt) {
          const file = await tx.storedFile.create({
            data: {
              purpose: 'PAYMENT_RECEIPT',
              mimeType: 'image/png',
              sizeBytes: RECEIPT_PNG.length,
              sha256: `${receiptSha.slice(0, 56)}${spec.index.toString(16).padStart(8, '0')}`,
              content: new Uint8Array(RECEIPT_PNG),
              uploadedById: cashier.id,
            },
          });
          await tx.payment.create({
            data: {
              orderId,
              method: condition === 'CASH' ? 'PIX' : 'CREDIT',
              amountCents: unit,
              installments: condition === 'CASH' ? 1 : (spec.product.maxInstallments ?? 1),
              transactionId: `DEMO-TX-${spec.index}`,
              receiptFileId: file.id,
              registeredById: cashier.id,
              clientRequestId: randomUUID(),
              createdAt: paidAt,
            },
          });
        }
      };
      const [p1, p2, p3] = products as [(typeof products)[number], (typeof products)[number], (typeof products)[number]];
      const [s1, s2, s3, s4] = sellers as [(typeof sellers)[number], (typeof sellers)[number], (typeof sellers)[number], (typeof sellers)[number]];
      const specs: Parameters<typeof buildOrder>[0][] = [
        { index: 20, status: 'OPEN', product: p1, seller: s1, minutesAgo: 12 },
        { index: 21, status: 'OPEN', product: p3, seller: s2, minutesAgo: 8 },
        { index: 22, status: 'CLOSED', product: p2, seller: s1, minutesAgo: 50, condition: 'INSTALLMENTS' },
        { index: 23, status: 'CLOSED', product: p1, seller: s3, minutesAgo: 40 },
        { index: 24, status: 'FORM_FILLED', product: p2, seller: s2, minutesAgo: 70 },
        { index: 25, status: 'PAID', product: p1, seller: s1, minutesAgo: 120 },
        { index: 26, status: 'PAID', product: p2, seller: s2, minutesAgo: 110, condition: 'INSTALLMENTS' },
        { index: 27, status: 'PAID', product: p3, seller: s4, minutesAgo: 95 },
        { index: 28, status: 'CONTRACT_SIGNED', product: p1, seller: s3, minutesAgo: 200 },
        { index: 29, status: 'PAID', product: p3, seller: null, minutesAgo: 60 },
        { index: 30, status: 'CANCELED', product: p1, seller: s4, minutesAgo: 180 },
      ];
      for (const spec of specs) await buildOrder(spec);

      // ── Avisos de demonstração ──────────────────────────────────────────────────────────────────────
      await tx.notice.createMany({
        data: [
          { eventId: event.id, kind: 'ANNOUNCEMENT', title: 'Admin', body: 'Bem-vindos ao ambiente de demonstração do Mirante.', authorId: admin.id, sentAt: new Date(now - 3 * HOUR_MS), audienceRoles: [], targetUserIds: [] },
          { eventId: event.id, kind: 'SYSTEM', body: 'Dados de demonstração carregados.', sentAt: new Date(now - 2 * HOUR_MS), audienceRoles: [], targetUserIds: [] },
        ],
      });
      await tx.auditLog.create({
        data: { action: 'user.batch_imported', outcome: 'SUCCESS', actorUserId: admin.id, actorRoles: ['ADMIN'], actorLabel: admin.name, entityType: 'user', metadata: { source: 'seed-demo' } },
      });

      return { staff: team.length + 1, participants: customers.length, checkedIn: checkedTickets.length, orders: specs.length };
    },
    { timeout: 180_000, maxWait: 30_000 },
  );

  log(
    `concluído: ${result.staff} pessoas da equipe, ${result.participants} participantes (${result.checkedIn} ativos hoje), 3 produtos de demonstração, 4 marcos fictícios e ${result.orders} pedidos.`,
  );
  log(`senha de todas as contas de demonstração: SEED_DEMO_PASSWORD (e-mails *@${DEMO_EMAIL_DOMAIN}; entram também por CPF ou WhatsApp).`);
  return { skipped: false, ...result };
}
