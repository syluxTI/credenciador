/* eslint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return -- o corpo das respostas do supertest é `any`; os testes o inspecionam livremente */
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { generateCnpj, generateCpf } from '../src/cli/document-generator.js';
import {
  createCustomer,
  createEvent,
  createStaffUser,
  createTestApp,
  createTicket,
  type TestApp,
} from './helpers/index.js';

/**
 * Prova cada restrição que o Prisma NÃO modela (migration "custom_constraints"): índices únicos parciais,
 * CHECKs e triggers append-only. As violações são feitas em SQL bruto com o driver `pg` para conferir o
 * SQLSTATE e o NOME da restrição (o Prisma traduziria/mascararia).
 */
describe('restrições do banco (migrations)', () => {
  let ctx: TestApp;
  let db: pg.Client;

  beforeAll(async () => {
    ctx = await createTestApp();
    db = new pg.Client({ connectionString: ctx.database.url });
    await db.connect();
  });
  afterAll(async () => {
    await db.end();
    await ctx.close();
  });

  /** Executa o SQL e exige falha com o SQLSTATE e (opcional) a restrição indicados. */
  async function expectViolation(
    sql: string,
    params: unknown[],
    expected: { code: string; constraint?: string },
  ): Promise<void> {
    let error: (Error & { code?: string; constraint?: string }) | undefined;
    try {
      await db.query(sql, params);
    } catch (caught) {
      error = caught as Error & { code?: string; constraint?: string };
    }
    expect(error, `esperava violação em: ${sql}`).toBeDefined();
    expect(error?.code).toBe(expected.code);
    if (expected.constraint) expect(error?.constraint).toBe(expected.constraint);
  }

  const UNIQUE = '23505';
  const CHECK = '23514';
  const APPEND_ONLY = 'CRD01';

  describe('extensões e índices de busca', () => {
    it('citext e pg_trgm instalados; busca por nome usa o GIN trigram e a de prefixo usa o índice de documento', async () => {
      const ext = await db.query<{ extname: string }>(
        "SELECT extname FROM pg_extension WHERE extname IN ('citext','pg_trgm')",
      );
      expect(ext.rows.map((row) => row.extname).sort()).toEqual(['citext', 'pg_trgm']);

      await db.query('BEGIN');
      try {
        await db.query('SET LOCAL enable_seqscan = off');
        const trgm = await db.query("EXPLAIN SELECT id FROM customers WHERE name_search LIKE '%silva%'");
        expect(trgm.rows.map((r) => r['QUERY PLAN']).join('\n')).toContain('customers_name_search_trgm_idx');
        const prefix = await db.query("EXPLAIN SELECT id FROM customers WHERE document LIKE '5299%'");
        expect(prefix.rows.map((r) => r['QUERY PLAN']).join('\n')).toContain('customers_document_prefix_idx');
      } finally {
        await db.query('ROLLBACK');
      }
    });

    it('e-mail em citext: comparação sem diferenciar maiúsculas', async () => {
      const { user } = await createStaffUser(ctx, 'ADMIN', { email: 'Citext.Teste@Exemplo.test' });
      const found = await ctx.prisma.user.findFirst({ where: { email: 'CITEXT.TESTE@EXEMPLO.TEST' } });
      expect(found?.id).toBe(user.id);
    });
  });

  describe('events', () => {
    it('no máximo UM evento padrão (índice único parcial)', async () => {
      await createEvent(ctx, { isDefault: true });
      await createEvent(ctx, { isDefault: false });
      await createEvent(ctx, { isDefault: false });
      await expect(createEvent(ctx, { isDefault: true })).rejects.toThrow();
      await expectViolation(
        `INSERT INTO events (id, slug, name, is_default, updated_at) VALUES ($1, $2, 'X', true, now())`,
        [randomUUID(), `dup-${randomUUID()}`],
        { code: UNIQUE, constraint: 'events_one_default_idx' },
      );
    });

    it('ends_at >= starts_at', async () => {
      await expectViolation(
        `INSERT INTO events (id, slug, name, starts_at, ends_at, updated_at) VALUES ($1, $2, 'X', '2026-12-02', '2026-12-01', now())`,
        [randomUUID(), `periodo-${randomUUID()}`],
        { code: CHECK, constraint: 'events_ends_after_starts_chk' },
      );
      await db.query(
        `INSERT INTO events (id, slug, name, starts_at, ends_at, updated_at) VALUES ($1, $2, 'ok', '2026-12-01', '2026-12-01', now())`,
        [randomUUID(), `igual-${randomUUID()}`],
      );
      await db.query(
        `INSERT INTO events (id, slug, name, ends_at, updated_at) VALUES ($1, $2, 'ok', '2026-12-01', now())`,
        [randomUUID(), `so-fim-${randomUUID()}`],
      );
    });
  });

  describe('customers: formato do documento por tipo', () => {
    const insert = (document: string, type: 'CPF' | 'CNPJ') =>
      db.query(
        `INSERT INTO customers (id, document, document_type, updated_at) VALUES ($1, $2, $3::"DocumentType", now())`,
        [randomUUID(), document, type],
      );
    const violation = (document: string, type: 'CPF' | 'CNPJ') =>
      expectViolation(
        `INSERT INTO customers (id, document, document_type, updated_at) VALUES ($1, $2, $3::"DocumentType", now())`,
        [randomUUID(), document, type],
        {
          code: CHECK,
          constraint: 'customers_document_format_chk',
        },
      );

    it('CPF exige exatamente 11 dígitos', async () => {
      await insert(generateCpf(), 'CPF');
      await violation('1234567890', 'CPF');
      await violation('123456789012', 'CPF');
      await violation('1234567890A', 'CPF');
      await violation('123.456.789-09', 'CPF');
    });

    it('CNPJ exige ^[0-9A-Z]{12}[0-9]{2}$ (numérico e alfanumérico válidos)', async () => {
      await insert(generateCnpj(), 'CNPJ');
      await insert(generateCnpj({ alphanumeric: true }), 'CNPJ');
      await violation('12ABC34501DE5', 'CNPJ'); // 13 caracteres
      await violation('12abc34501de56', 'CNPJ'); // minúsculas
      await violation('12ABC34501DEAB', 'CNPJ'); // dígitos verificadores não numéricos
      await violation('12345678', 'CNPJ');
    });

    it('o tipo precisa combinar com o formato (CPF com 14 caracteres e CNPJ com 11 dígitos falham)', async () => {
      await violation(generateCnpj(), 'CPF');
      await violation(generateCpf(), 'CNPJ');
    });

    it('documento é único', async () => {
      const cpf = generateCpf();
      await insert(cpf, 'CPF');
      await expectViolation(
        `INSERT INTO customers (id, document, document_type, updated_at) VALUES ($1, $2, 'CPF', now())`,
        [randomUUID(), cpf],
        { code: UNIQUE, constraint: 'customers_document_key' },
      );
    });
  });

  describe('users (equipe)', () => {
    const base = (over: Record<string, string | null> = {}) => {
      const row = { id: randomUUID(), name: 'Pessoa', display: 'Pessoa', cpf: null, whatsapp: null, email: `p-${randomUUID()}@exemplo.test`, status: 'INVITED', hash: null, ...over };
      return {
        sql: `INSERT INTO users (id, roles, status, name, display_name, cpf, whatsapp, email, password_hash, updated_at)
              VALUES ($1, ARRAY['SELLER']::"Role"[], $2::"UserStatus", $3, $4, $5, $6, $7, $8, now())`,
        params: [row.id, row.status, row.name, row.display, row.cpf, row.whatsapp, row.email, row.hash],
      };
    };

    it('perfis: ao menos um, salvo conta bloqueada ou desativada (users_roles_not_empty_chk)', async () => {
      // Convidada (padrão) ou ativa sem perfil: recusada.
      await expectViolation(
        `INSERT INTO users (id, roles, name, display_name, email, updated_at) VALUES ($1, ARRAY[]::"Role"[], 'X', 'X', 'x@exemplo.test', now())`,
        [randomUUID()],
        { code: CHECK, constraint: 'users_roles_not_empty_chk' },
      );
      // Bloqueada sem perfil (prestador cadastrado; o admin define o perfil e libera depois): aceita.
      const id = randomUUID();
      await ctx.prisma.$executeRawUnsafe(
        `INSERT INTO users (id, roles, status, blocked_at, name, display_name, email, updated_at)
         VALUES ($1, ARRAY[]::"Role"[], 'BLOCKED', now(), 'Y', 'Y', $2, now())`,
        id,
        `bloq-${id.slice(0, 8)}@exemplo.test`,
      );
      // ...mas não pode ser liberada sem perfil.
      await expectViolation(`UPDATE users SET status = 'ACTIVE', blocked_at = NULL, password_hash = 'hash-de-teste' WHERE id = $1`, [id], {
        code: CHECK,
        constraint: 'users_roles_not_empty_chk',
      });
    });

    it('precisa de ao menos um identificador de login (CPF, WhatsApp ou e-mail)', async () => {
      const { sql, params } = base({ email: null });
      await expectViolation(sql, params, { code: CHECK, constraint: 'users_login_identifier_chk' });
    });

    it('formatos: CPF com 11 dígitos; WhatsApp com 55 + DDD + número', async () => {
      await expectViolation(...(Object.values(base({ cpf: '123' })) as [string, unknown[]]), { code: CHECK, constraint: 'users_cpf_format_chk' });
      await expectViolation(...(Object.values(base({ whatsapp: '11998123344' })) as [string, unknown[]]), { code: CHECK, constraint: 'users_whatsapp_format_chk' });
      const ok = base({ cpf: generateCpf(), whatsapp: '5561998123344' });
      await db.query(ok.sql, ok.params);
    });

    it('pessoa ATIVA exige senha; convidada não', async () => {
      const active = base({ status: 'ACTIVE' });
      await expectViolation(active.sql, active.params, { code: CHECK, constraint: 'users_active_password_chk' });
      const invited = base({ status: 'INVITED' });
      await db.query(invited.sql, invited.params);
    });

    it('BLOCKED <-> blocked_at e DEACTIVATED <-> deactivated_at; ninguém lidera a si mesmo', async () => {
      const blocked = base({ status: 'BLOCKED' });
      await expectViolation(blocked.sql, blocked.params, { code: CHECK, constraint: 'users_blocked_consistency_chk' });
      const deactivated = base({ status: 'DEACTIVATED' });
      await expectViolation(deactivated.sql, deactivated.params, { code: CHECK, constraint: 'users_deactivated_consistency_chk' });
      const { user } = await createStaffUser(ctx, 'LEADER');
      await expectViolation(`UPDATE users SET leader_id = id WHERE id = $1`, [user.id], { code: CHECK, constraint: 'users_leader_not_self_chk' });
    });

    it('CPF, WhatsApp e e-mail únicos (e-mail sem diferenciar maiúsculas)', async () => {
      const cpf = generateCpf();
      const first = base({ cpf, whatsapp: '5521988887777', email: 'unico@exemplo.test' });
      await db.query(first.sql, first.params);
      await expectViolation(...(Object.values(base({ cpf })) as [string, unknown[]]), { code: UNIQUE, constraint: 'users_cpf_key' });
      await expectViolation(...(Object.values(base({ whatsapp: '5521988887777' })) as [string, unknown[]]), { code: UNIQUE, constraint: 'users_whatsapp_key' });
      await expectViolation(...(Object.values(base({ email: 'UNICO@exemplo.test' })) as [string, unknown[]]), { code: UNIQUE, constraint: 'users_email_key' });
    });

    it('convite: um aberto por pessoa; usado ou revogado não conta; validade depois da criação', async () => {
      const { user } = await createStaffUser(ctx, 'SELLER');
      const insert = (hash: string, extra = '') =>
        db.query(
          `INSERT INTO staff_invites (id, user_id, token_hash, expires_at, created_at ${extra ? ', ' + extra.split('=')[0] : ''})
           VALUES ($1, $2, $3, now() + interval '48 hours', now() ${extra ? ', now()' : ''})`,
          [randomUUID(), user.id, hash.padEnd(64, '0')],
        );
      await insert('a1');
      await expectViolation(
        `INSERT INTO staff_invites (id, user_id, token_hash, expires_at) VALUES ($1, $2, $3, now() + interval '1 hour')`,
        [randomUUID(), user.id, 'a2'.padEnd(64, '0')],
        { code: UNIQUE, constraint: 'staff_invites_one_open_per_user_key' },
      );
      await db.query(`UPDATE staff_invites SET revoked_at = now() WHERE user_id = $1`, [user.id]);
      await insert('a3');
      await expectViolation(
        `INSERT INTO staff_invites (id, user_id, token_hash, expires_at, created_at) VALUES ($1, $2, $3, now() - interval '1 hour', now())`,
        [randomUUID(), user.id, 'a4'.padEnd(64, '0')],
        { code: CHECK, constraint: 'staff_invites_expiry_chk' },
      );
    });

    it('arquivos: no máximo 5 MiB, tamanho confere com o conteúdo, tipos permitidos, foto não é PDF', async () => {
      const { user } = await createStaffUser(ctx, 'SELLER');
      const file = (purpose: string, mime: string, size: number, content: Buffer) =>
        db.query(
          `INSERT INTO stored_files (id, purpose, mime_type, size_bytes, sha256, content, uploaded_by_id)
           VALUES ($1, $2::"FilePurpose", $3, $4, $5, $6, $7)`,
          [randomUUID(), purpose, mime, size, 'f'.repeat(64), content, user.id],
        );
      await file('USER_PHOTO', 'image/png', 3, Buffer.from([1, 2, 3]));
      await expectViolation(
        `INSERT INTO stored_files (id, purpose, mime_type, size_bytes, sha256, content, uploaded_by_id) VALUES ($1, 'USER_PHOTO', 'image/png', 9, $2, $3, $4)`,
        [randomUUID(), 'f'.repeat(64), Buffer.from([1, 2, 3]), user.id],
        { code: CHECK, constraint: 'stored_files_size_chk' },
      );
      await expectViolation(
        `INSERT INTO stored_files (id, purpose, mime_type, size_bytes, sha256, content, uploaded_by_id) VALUES ($1, 'PAYMENT_RECEIPT', 'text/html', 1, $2, $3, $4)`,
        [randomUUID(), 'f'.repeat(64), Buffer.from([1]), user.id],
        { code: CHECK, constraint: 'stored_files_mime_chk' },
      );
      await expectViolation(
        `INSERT INTO stored_files (id, purpose, mime_type, size_bytes, sha256, content, uploaded_by_id) VALUES ($1, 'USER_PHOTO', 'application/pdf', 1, $2, $3, $4)`,
        [randomUUID(), 'f'.repeat(64), Buffer.from([1]), user.id],
        { code: CHECK, constraint: 'stored_files_photo_mime_chk' },
      );
    });
  });

  describe('tickets', () => {
    it('status VALIDATED <-> validated_at', async () => {
      const event = await ctx.prisma.event.findFirstOrThrow({ where: { isDefault: true } });
      const customer = await createCustomer(ctx);
      await expectViolation(
        `INSERT INTO tickets (id, event_id, customer_id, status, source, updated_at) VALUES ($1, $2, $3, 'VALIDATED', 'SPREADSHEET', now())`,
        [randomUUID(), event.id, customer.id],
        { code: CHECK, constraint: 'tickets_validated_at_chk' },
      );
      await expectViolation(
        `INSERT INTO tickets (id, event_id, customer_id, status, source, validated_at, updated_at) VALUES ($1, $2, $3, 'PENDING', 'SPREADSHEET', now(), now())`,
        [randomUUID(), event.id, customer.id],
        { code: CHECK, constraint: 'tickets_validated_at_chk' },
      );
      await expectViolation(
        `INSERT INTO tickets (id, event_id, customer_id, status, source, validated_at, revoked_at, updated_at) VALUES ($1, $2, $3, 'REVOKED', 'SPREADSHEET', now(), now(), now())`,
        [randomUUID(), event.id, customer.id],
        { code: CHECK, constraint: 'tickets_validated_at_chk' },
      );
      await db.query(
        `INSERT INTO tickets (id, event_id, customer_id, status, source, validated_at, updated_at) VALUES ($1, $2, $3, 'VALIDATED', 'SPREADSHEET', now(), now())`,
        [randomUUID(), event.id, customer.id],
      );
    });

    it('consistência do QR: nonce, hashes e emissão são todos nulos ou todos preenchidos', async () => {
      const event = await ctx.prisma.event.findFirstOrThrow({ where: { isDefault: true } });
      const customer = await createCustomer(ctx);
      const hex = (): string => randomUUID().replace(/-/g, '').padEnd(64, '0');
      const partial = [
        `INSERT INTO tickets (id, event_id, customer_id, source, token_nonce, updated_at) VALUES ($1, $2, $3, 'SPREADSHEET', '\\x00112233445566778899aabbccddeeff', now())`,
        `INSERT INTO tickets (id, event_id, customer_id, source, token_hash, updated_at) VALUES ($1, $2, $3, 'SPREADSHEET', '${hex()}', now())`,
        `INSERT INTO tickets (id, event_id, customer_id, source, short_code_hash, updated_at) VALUES ($1, $2, $3, 'SPREADSHEET', '${hex()}', now())`,
        `INSERT INTO tickets (id, event_id, customer_id, source, digital_issued_at, updated_at) VALUES ($1, $2, $3, 'SPREADSHEET', now(), now())`,
        `INSERT INTO tickets (id, event_id, customer_id, source, token_nonce, token_hash, short_code_hash, updated_at) VALUES ($1, $2, $3, 'SPREADSHEET', '\\x00112233445566778899aabbccddeeff', '${hex()}', '${hex()}', now())`,
      ];
      for (const sql of partial) {
        await expectViolation(sql, [randomUUID(), event.id, customer.id], {
          code: CHECK,
          constraint: 'tickets_qr_consistency_chk',
        });
      }
      await db.query(
        `INSERT INTO tickets (id, event_id, customer_id, source, token_nonce, token_hash, short_code_hash, digital_issued_at, updated_at) VALUES ($1, $2, $3, 'SPREADSHEET', '\\x00112233445566778899aabbccddeeff', '${hex()}', '${hex()}', now(), now())`,
        [randomUUID(), event.id, customer.id],
      );
    });

    it('ingresso externo único por (evento, external_ticket_id)', async () => {
      const eventA = await createEvent(ctx, { isDefault: false });
      const eventB = await createEvent(ctx, { isDefault: false });
      const customer = await createCustomer(ctx);
      const other = await createCustomer(ctx);
      await createTicket(ctx, {
        event: eventA,
        customer,
        source: 'EDUZZ',
        externalTicketId: 'EXT-1',
        externalOrderId: 'P1',
      });
      const sql = `INSERT INTO tickets (id, event_id, customer_id, source, external_ticket_id, external_order_id, updated_at) VALUES ($1, $2, $3, $4::"TicketSource", 'EXT-1', $5, now())`;
      await expectViolation(sql, [randomUUID(), eventA.id, other.id, 'EDUZZ', 'P2'], {
        code: UNIQUE,
        constraint: 'tickets_external_ticket_key',
      });
      await db.query(sql, [randomUUID(), eventB.id, other.id, 'EDUZZ', 'P2']); // outro evento: ok
      // a origem não faz parte da identidade (§8.2): mesmo código com outra origem no mesmo evento também conflita
      await expectViolation(sql, [randomUUID(), eventA.id, other.id, 'SPREADSHEET', 'P2'], {
        code: UNIQUE,
        constraint: 'tickets_external_ticket_key',
      });
    });

    it('CHECK revogação: REVOKED <-> revoked_at', async () => {
      const event = await ctx.prisma.event.findFirstOrThrow({ where: { isDefault: true } });
      const customer = await createCustomer(ctx);
      await expectViolation(
        `INSERT INTO tickets (id, event_id, customer_id, status, source, updated_at) VALUES ($1, $2, $3, 'REVOKED', 'SPREADSHEET', now())`,
        [randomUUID(), event.id, customer.id],
        { code: CHECK, constraint: 'tickets_revoked_consistency_chk' },
      );
      await expectViolation(
        `INSERT INTO tickets (id, event_id, customer_id, status, source, revoked_at, updated_at) VALUES ($1, $2, $3, 'PENDING', 'SPREADSHEET', now(), now())`,
        [randomUUID(), event.id, customer.id],
        { code: CHECK, constraint: 'tickets_revoked_consistency_chk' },
      );
      await db.query(
        `INSERT INTO tickets (id, event_id, customer_id, status, source, revoked_at, updated_at) VALUES ($1, $2, $3, 'REVOKED', 'SPREADSHEET', now(), now())`,
        [randomUUID(), event.id, customer.id],
      );
    });

    it('trigger: VALIDATED é terminal (não muda situação, titular, evento ou horário)', async () => {
      const event = await ctx.prisma.event.findFirstOrThrow({ where: { isDefault: true } });
      const customer = await createCustomer(ctx);
      const other = await createCustomer(ctx);
      const id = randomUUID();
      await db.query(
        `INSERT INTO tickets (id, event_id, customer_id, status, source, validated_at, updated_at) VALUES ($1, $2, $3, 'VALIDATED', 'SPREADSHEET', now(), now())`,
        [id, event.id, customer.id],
      );
      await expectViolation(`UPDATE tickets SET status = 'PENDING', validated_at = NULL WHERE id = $1`, [id], {
        code: 'CRD02',
      });
      await expectViolation(
        `UPDATE tickets SET status = 'REVOKED', revoked_at = now() WHERE id = $1`,
        [id],
        { code: 'CRD02' },
      );
      await expectViolation(`UPDATE tickets SET customer_id = $2 WHERE id = $1`, [id, other.id], {
        code: 'CRD02',
      });
      await expectViolation(`UPDATE tickets SET validated_at = now() + interval '1 hour' WHERE id = $1`, [id], {
        code: 'CRD02',
      });
      // campos não protegidos continuam editáveis
      await db.query(`UPDATE tickets SET external_order_id = 'P9' WHERE id = $1`, [id]);
    });

    it('índice único parcial: uma importação PROCESSING por evento', async () => {
      const event = await createEvent(ctx, { isDefault: false });
      const { user } = await createStaffUser(ctx, 'ADMIN');
      const insert = (status: string) =>
        db.query(
          `INSERT INTO imports (id, event_id, uploaded_by_id, file_name, file_type, file_size_bytes, file_sha256, status, updated_at)
           VALUES ($1, $2, $3, 'a.csv', 'CSV', 1, repeat('a', 64), $4::"ImportStatus", now())`,
          [randomUUID(), event.id, user.id, status],
        );
      await insert('PROCESSING');
      await insert('COMPLETED');
      await insert('COMPLETED');
      await expectViolation(
        `INSERT INTO imports (id, event_id, uploaded_by_id, file_name, file_type, file_size_bytes, file_sha256, status, updated_at)
         VALUES ($1, $2, $3, 'b.csv', 'CSV', 1, repeat('b', 64), 'PROCESSING', now())`,
        [randomUUID(), event.id, user.id],
        { code: UNIQUE, constraint: 'imports_one_processing_per_event' },
      );
    });

    it('sem ingresso externo: um ingresso por cliente por pedido (pedido nulo conta como vazio)', async () => {
      const event = await createEvent(ctx, { isDefault: false });
      const customer = await createCustomer(ctx);
      const insert = (order: string | null) =>
        db.query(
          `INSERT INTO tickets (id, event_id, customer_id, source, external_order_id, updated_at) VALUES ($1, $2, $3, 'SPREADSHEET', $4, now())`,
          [randomUUID(), event.id, customer.id, order],
        );
      const violation = (order: string | null) =>
        expectViolation(
          `INSERT INTO tickets (id, event_id, customer_id, source, external_order_id, updated_at) VALUES ($1, $2, $3, 'SPREADSHEET', $4, now())`,
          [randomUUID(), event.id, customer.id, order],
          {
            code: UNIQUE,
            constraint: 'tickets_customer_order_key',
          },
        );
      await insert(null);
      await violation(null); // reimportar a mesma planilha não duplica
      await insert('PEDIDO-1');
      await violation('PEDIDO-1');
      await insert('PEDIDO-2'); // mesmo cliente, outro pedido: permitido (cliente com 2 ingressos)
      // com external_ticket_id preenchido a regra do pedido não se aplica
      await db.query(
        `INSERT INTO tickets (id, event_id, customer_id, source, external_ticket_id, external_order_id, updated_at) VALUES ($1, $2, $3, 'EDUZZ', 'A', 'PEDIDO-1', now())`,
        [randomUUID(), event.id, customer.id],
      );
      await db.query(
        `INSERT INTO tickets (id, event_id, customer_id, source, external_ticket_id, external_order_id, updated_at) VALUES ($1, $2, $3, 'EDUZZ', 'B', 'PEDIDO-1', now())`,
        [randomUUID(), event.id, customer.id],
      );
    });

    it('token_hash e short_code_hash são únicos', async () => {
      const a = await createTicket(ctx, { digital: true });
      const b = await createTicket(ctx);
      const row = a.ticket;
      await expectViolation(
        `UPDATE tickets SET token_nonce = $2, token_hash = $3, short_code_hash = $4, digital_issued_at = now() WHERE id = $1`,
        [b.ticket.id, Buffer.alloc(16, 1), row.tokenHash, 'f'.repeat(64)],
        { code: UNIQUE, constraint: 'tickets_token_hash_key' },
      );
      await expectViolation(
        `UPDATE tickets SET token_nonce = $2, token_hash = $3, short_code_hash = $4, digital_issued_at = now() WHERE id = $1`,
        [b.ticket.id, Buffer.alloc(16, 1), 'e'.repeat(64), row.shortCodeHash],
        { code: UNIQUE, constraint: 'tickets_short_code_hash_key' },
      );
    });
  });

  describe('ticket_validations: validação única e idempotência', () => {
    const insertValidation = (ticketId: string, userId: string, outcome: string, requestId: string | null, day = '2026-11-20') =>
      db.query(
        `INSERT INTO ticket_validations (id, ticket_id, event_id, event_day, validated_by_id, outcome, method, request_id)
         VALUES ($1, $2, (SELECT event_id FROM tickets WHERE id = $2), $6::date, $3, $4::"ValidationOutcome", 'MANUAL_SEARCH', $5)`,
        [randomUUID(), ticketId, userId, outcome, requestId, day],
      );

    it('no máximo UMA validação APROVADA por ingresso POR DIA (o dia 21 aceita novo); DUPLICATE/REVOKED ilimitadas', async () => {
      const { ticket } = await createTicket(ctx);
      const { user } = await createStaffUser(ctx, 'CREDENTIALER');
      await insertValidation(ticket.id, user.id, 'APPROVED', null, '2026-11-20');
      await expectViolation(
        `INSERT INTO ticket_validations (id, ticket_id, event_id, event_day, validated_by_id, outcome, method) VALUES ($1, $2, (SELECT event_id FROM tickets WHERE id = $2), '2026-11-20', $3, 'APPROVED', 'QR_NATIVE')`,
        [randomUUID(), ticket.id, user.id],
        { code: UNIQUE, constraint: 'ticket_validations_one_approved_per_day_key' },
      );
      await insertValidation(ticket.id, user.id, 'APPROVED', null, '2026-11-21');
      await insertValidation(ticket.id, user.id, 'DUPLICATE', null);
      await insertValidation(ticket.id, user.id, 'DUPLICATE', null);
      await insertValidation(ticket.id, user.id, 'REVOKED', null);
    });

    it('idempotência: (validated_by_id, request_id) único; outro operador ou request_id nulo não conflitam', async () => {
      const { ticket } = await createTicket(ctx);
      const first = await createStaffUser(ctx, 'CREDENTIALER');
      const second = await createStaffUser(ctx, 'CREDENTIALER');
      const requestId = randomUUID();
      await insertValidation(ticket.id, first.user.id, 'DUPLICATE', requestId);
      await expectViolation(
        `INSERT INTO ticket_validations (id, ticket_id, event_id, event_day, validated_by_id, outcome, method, request_id) VALUES ($1, $2, (SELECT event_id FROM tickets WHERE id = $2), '2026-11-20', $3, 'DUPLICATE', 'QR_NATIVE', $4)`,
        [randomUUID(), ticket.id, first.user.id, requestId],
        { code: UNIQUE, constraint: 'ticket_validations_request_key' },
      );
      await insertValidation(ticket.id, second.user.id, 'DUPLICATE', requestId);
      await insertValidation(ticket.id, first.user.id, 'DUPLICATE', null);
      await insertValidation(ticket.id, first.user.id, 'DUPLICATE', null);
    });

    it('índice parcial dos ativos do dia existe', async () => {
      const result = await db.query<{ indexdef: string }>(
        "SELECT indexdef FROM pg_indexes WHERE indexname = 'ticket_validations_active_day_idx'",
      );
      expect(result.rows[0]?.indexdef).toMatch(/event_day, created_at\) WHERE \(outcome = 'APPROVED'/);
    });
  });

  describe('tabelas append-only (trigger)', () => {
    async function seedValidation(): Promise<string> {
      const { ticket } = await createTicket(ctx);
      const { user } = await createStaffUser(ctx, 'CREDENTIALER');
      const id = randomUUID();
      await db.query(
        `INSERT INTO ticket_validations (id, ticket_id, event_id, event_day, validated_by_id, outcome, method) VALUES ($1, $2, (SELECT event_id FROM tickets WHERE id = $2), '2026-11-20', $3, 'DUPLICATE', 'QR_NATIVE')`,
        [id, ticket.id, user.id],
      );
      return id;
    }
    async function seedAudit(): Promise<string> {
      const id = randomUUID();
      await db.query(
        `INSERT INTO audit_logs (id, action, outcome) VALUES ($1, 'auth.login.success', 'SUCCESS')`,
        [id],
      );
      return id;
    }

    it('ticket_validations: UPDATE e DELETE são proibidos', async () => {
      const id = await seedValidation();
      await expectViolation(`UPDATE ticket_validations SET outcome = 'REVOKED' WHERE id = $1`, [id], {
        code: APPEND_ONLY,
      });
      await expectViolation(`DELETE FROM ticket_validations WHERE id = $1`, [id], { code: APPEND_ONLY });
      await expectViolation(`UPDATE ticket_validations SET outcome = 'REVOKED'`, [], { code: APPEND_ONLY });
      await expect(
        ctx.prisma.ticketValidation.update({ where: { id }, data: { method: 'SHORT_CODE' } }),
      ).rejects.toThrow(/append-only/);
      await expect(ctx.prisma.ticketValidation.deleteMany({ where: { id } })).rejects.toThrow(/append-only/);
      expect(await ctx.prisma.ticketValidation.count({ where: { id } })).toBe(1);
    });

    it('audit_logs: UPDATE e DELETE são proibidos', async () => {
      const id = await seedAudit();
      await expectViolation(`UPDATE audit_logs SET action = 'x' WHERE id = $1`, [id], { code: APPEND_ONLY });
      await expectViolation(`DELETE FROM audit_logs WHERE id = $1`, [id], { code: APPEND_ONLY });
      await expect(ctx.prisma.auditLog.deleteMany({})).rejects.toThrow(/append-only/);
    });

    it("DELETE só é aceito com app.retention_purge = 'on' (SET LOCAL na transação); UPDATE continua proibido", async () => {
      const auditId = await seedAudit();
      const validationId = await seedValidation();

      await db.query('BEGIN');
      await db.query("SET LOCAL app.retention_purge = 'on'");
      await expectViolation(`UPDATE audit_logs SET action = 'x' WHERE id = $1`, [auditId], {
        code: APPEND_ONLY,
      });
      await db.query('ROLLBACK');

      await db.query('BEGIN');
      await db.query("SET LOCAL app.retention_purge = 'on'");
      const del = await db.query('DELETE FROM audit_logs WHERE id = $1', [auditId]);
      await db.query('DELETE FROM ticket_validations WHERE id = $1', [validationId]);
      await db.query('COMMIT');
      expect(del.rowCount).toBe(1);
      expect(await ctx.prisma.auditLog.count({ where: { id: auditId } })).toBe(0);
      expect(await ctx.prisma.ticketValidation.count({ where: { id: validationId } })).toBe(0);

      // Fora da transação o ajuste some (SET LOCAL): voltou a proibir.
      const again = await seedAudit();
      await expectViolation('DELETE FROM audit_logs WHERE id = $1', [again], { code: APPEND_ONLY });
      // Valor diferente de 'on' não libera.
      await db.query('BEGIN');
      await db.query("SET LOCAL app.retention_purge = 'off'");
      await expectViolation('DELETE FROM audit_logs WHERE id = $1', [again], { code: APPEND_ONLY });
      await db.query('ROLLBACK');
    });
  });
});
