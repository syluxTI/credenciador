import { deriveDisplayName, normalizeKey, normalizeSearchText, type Role } from '@credenciador/shared';
import type { CliContext } from '../../context.js';
import { generateCnpj, generateCpf } from '../../document-generator.js';
import { COMPANY_NAMES, FIRST_NAMES, LAST_NAMES } from '../demo-names.js';
import { MIN_PASSWORD_LENGTH } from './context.js';
import { log, TEST_EMAIL_DOMAIN, TEST_NAME_PREFIX, TEST_TEAM_NAME, TEST_TICKET_PREFIX } from './marks.js';
import { STAFF } from './seed.js';

/** Código dos ingressos do teste de fluxo: TESTE-FLUXO-0001 ... (fora da numeração do seed completo). */
export const FLOW_TICKET_PREFIX = `${TEST_TICKET_PREFIX}FLUXO-`;
export const FLOW_DEFAULT_CUSTOMERS = 30;
/** Uma conta por função, com as mesmas chaves (e-mails) do seed completo. O líder vem primeiro (o vendedor entra na equipe dele). */
const FLOW_STAFF_KEYS = ['lider', 'admin', 'caixa', 'vendedor1', 'credenciador1'] as const;

export interface SeedFlowResult {
  dryRun: boolean;
  staff: { name: string; roles: Role[]; email: string; cpf: string | null; existed: boolean }[];
  customers: { code: string; name: string; cpf: string; category: string | null }[];
  customersExisting: number;
  /** Dos que já existiam, quantos já foram credenciados (não estão mais pendentes). */
  existingNotPending: number;
}

const flowCode = (i: number): string => `${FLOW_TICKET_PREFIX}${i.toString().padStart(4, '0')}`;
const pick = <T>(items: readonly T[]): T => items[Math.floor(Math.random() * items.length)] as T;

/**
 * Teste do fluxo completo em produção: UMA conta de teste por função (sem WhatsApp, para nunca entrar no envio de
 * acessos) e N participantes com ingresso PENDENTE (não credenciados). Não cria produto, marco, cronograma nem
 * categoria. Tudo leva as marcas do test-data e sai no `test-data remove`. Idempotente: as contas existentes são
 * reativadas com a senha informada; ingressos TESTE-FLUXO-NNNN que já existem não são recriados.
 */
export async function seedFlowTestData(
  ctx: CliContext,
  password: string,
  options: { customers: number; dryRun: boolean },
): Promise<SeedFlowResult> {
  const { prisma, passwords, tickets: tokens, audit } = ctx;
  if (password.length < MIN_PASSWORD_LENGTH) {
    throw new Error(`TEST_DATA_PASSWORD é obrigatória e precisa ter ao menos ${MIN_PASSWORD_LENGTH} caracteres.`);
  }
  if (!Number.isInteger(options.customers) || options.customers < 1 || options.customers > 200) {
    throw new Error('--customers precisa ser um inteiro entre 1 e 200.');
  }
  const passwordHash = await passwords.hash(password);
  const now = new Date();
  const specs = FLOW_STAFF_KEYS.map((key) => STAFF.find((s) => s.key === key)).filter((s) => s !== undefined);
  const emailOf = (key: string): string => `${key}@${TEST_EMAIL_DOMAIN}`;

  return prisma.$transaction(
    async (tx): Promise<SeedFlowResult> => {
      const event = await tx.event.findFirst({ where: { isDefault: true } });
      if (!event) throw new Error('Não há evento padrão: rode o bootstrap antes.');
      const result: SeedFlowResult = { dryRun: options.dryRun, staff: [], customers: [], customersExisting: 0, existingNotPending: 0 };

      const used = new Set<string>([
        ...(await tx.customer.findMany({ select: { document: true } })).map((c) => c.document),
        ...(await tx.user.findMany({ where: { cpf: { not: null } }, select: { cpf: true } })).map((u) => u.cpf as string),
      ]);
      const uniqueCpf = (): string => {
        for (;;) {
          const cpf = generateCpf();
          if (!used.has(cpf)) {
            used.add(cpf);
            return cpf;
          }
        }
      };

      // ── Equipe: uma conta por função (o vendedor fica na equipe do líder de teste) ───────────────────
      let leaderId: string | null = null;
      for (const spec of specs) {
        const isSeller = spec.roles.includes('SELLER');
        const isLeader = spec.roles.includes('LEADER');
        const team = isSeller || isLeader ? { teamName: TEST_TEAM_NAME } : { teamName: null };
        const sellerLeaderId: string | null = isSeller ? leaderId : null;
        const access = {
          roles: spec.roles,
          status: 'ACTIVE' as const,
          blockedAt: null,
          whatsapp: null,
          passwordHash,
          mustChangePassword: false,
          passwordChangedAt: now,
          ...team,
          leaderId: sellerLeaderId,
        };
        const found = await tx.user.findFirst({ where: { email: { equals: emailOf(spec.key), mode: 'insensitive' } } });
        let cpf = found?.cpf ?? null;
        if (!options.dryRun) {
          if (found) {
            await tx.user.update({ where: { id: found.id }, data: { name: spec.name, displayName: deriveDisplayName(spec.name), ...access } });
            if (isLeader) leaderId = found.id;
          } else {
            cpf = uniqueCpf();
            const created: { id: string } = await tx.user.create({
              data: { name: spec.name, displayName: deriveDisplayName(spec.name), email: emailOf(spec.key), cpf, ...access },
            });
            if (isLeader) leaderId = created.id;
          }
        }
        result.staff.push({ name: spec.name, roles: spec.roles, email: emailOf(spec.key), cpf, existed: Boolean(found) });
      }

      // ── Participantes com ingresso PENDENTE (categorias reais do evento; não cria categoria) ──────────
      const categories = await tx.ticketCategory.findMany({ where: { eventId: event.id }, orderBy: { name: 'asc' } });
      const byKey = new Map(categories.map((c) => [c.nameKey, c]));
      const categoryFor = (i: number) => {
        const tier = i % 6 === 0 ? 'VIP' : i % 3 === 0 ? 'Gold' : 'Silver';
        return byKey.get(normalizeKey(tier)) ?? categories[i % Math.max(categories.length, 1)] ?? null;
      };
      const codes = Array.from({ length: options.customers }, (_, k) => flowCode(k + 1));
      const existing = await tx.ticket.findMany({
        where: { eventId: event.id, externalTicketId: { in: codes } },
        select: { externalTicketId: true, status: true },
      });
      const existingCodes = new Set(existing.map((t) => t.externalTicketId));
      result.customersExisting = existing.length;
      result.existingNotPending = existing.filter((t) => t.status !== 'PENDING').length;

      const newTickets: string[] = [];
      for (const [k, code] of codes.entries()) {
        if (existingCodes.has(code)) continue;
        const i = k + 1;
        const name = `${TEST_NAME_PREFIX}${pick(FIRST_NAMES)} ${pick(LAST_NAMES)}`;
        const company = pick(COMPANY_NAMES);
        const document = uniqueCpf();
        const category = categoryFor(i);
        result.customers.push({ code, name, cpf: document, category: category?.name ?? null });
        if (options.dryRun) continue;
        const phone = `1199998${(1000 + i).toString()}`;
        const customer = await tx.customer.create({
          data: {
            document,
            documentType: 'CPF',
            name,
            nameSearch: normalizeSearchText(name),
            email: `fluxo${i.toString().padStart(3, '0')}@${TEST_EMAIL_DOMAIN}`,
            phone,
            phoneOriginal: phone,
            company,
            companySearch: normalizeSearchText(company),
            jobTitle: pick(['Diretor(a)', 'Sócio(a)', 'Gerente', 'Fundador(a)']),
            revenueRange: pick(['Até R$ 500 mil', 'R$ 500 mil a R$ 2 milhões', 'Acima de R$ 2 milhões']),
            employeeCount: pick(['1 a 10', '11 a 50', '51 a 200']),
            companyDocument: generateCnpj(),
            enrichedAt: now,
          },
        });
        const ticket = await tx.ticket.create({
          data: {
            eventId: event.id,
            customerId: customer.id,
            categoryId: category?.id ?? null,
            source: 'EDUZZ',
            origin: i % 8 === 0 ? 'COURTESY' : 'SALE',
            externalOrderId: `${FLOW_TICKET_PREFIX}PED-${i.toString().padStart(4, '0')}`,
            externalTicketId: code,
          },
        });
        newTickets.push(ticket.id);
      }
      if (!options.dryRun) {
        await tokens.issueForNewTickets(tx, newTickets);
        await audit.record(
          {
            action: 'user.batch_imported',
            outcome: 'SUCCESS',
            actor: { label: 'CLI test-data' },
            entityType: 'user',
            eventId: event.id,
            metadata: {
              source: 'test-data',
              operation: 'seed-flow',
              staffCreated: result.staff.filter((s) => !s.existed).length,
              participantsCreated: newTickets.length,
            },
          },
          tx,
        );
      }
      return result;
    },
    { timeout: 180_000, maxWait: 30_000 },
  );
}

export function logSeedFlow(r: SeedFlowResult): void {
  log(r.dryRun ? 'SIMULAÇÃO (--dry-run): nada foi gravado.' : 'Aplicado.');
  log('contas de teste (senha: TEST_DATA_PASSWORD; entram por e-mail ou CPF):');
  for (const s of r.staff) {
    log(`  ${s.name} [${s.roles.join('+')}] e-mail ${s.email} | CPF ${s.cpf ?? '(gerado ao aplicar)'}${s.existed ? ' (já existia: reativada)' : ''}`);
  }
  log(`participantes novos: ${r.customers.length}; já existiam: ${r.customersExisting} (credenciados: ${r.existingNotPending})`);
  for (const c of r.customers) log(`  ${c.code} | ${c.name} | CPF ${c.cpf} | ${c.category ?? 'sem categoria'}`);
}
