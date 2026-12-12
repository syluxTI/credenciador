import { readFileSync } from 'node:fs';
import { deriveDisplayName, emailSchema, isValidCpf, normalizeWhatsapp } from '@credenciador/shared';
import { z } from 'zod';
import type { CliContext } from '../context.js';

/** Linhas cruas da planilha (a normalização é feita aqui). Nunca ecoa o conteúdo nos erros. */
export const staffImportSchema = z.object({
  people: z
    .array(
      z.object({
        row: z.number().int().min(1),
        name: z.string().nullable().optional(),
        email: z.string().nullable().optional(),
        phone: z.string().nullable().optional(),
        cpf: z.string().nullable().optional(),
      }),
    )
    .min(1)
    .max(2000),
});
export type StaffImportInput = z.infer<typeof staffImportSchema>;

export interface StaffImportResult {
  dryRun: boolean;
  /** Números de linha (nunca dados pessoais). */
  created: number[];
  existing: number[];
  ignored: number[];
  /** CPF informado mas inválido (ficou sem CPF). */
  invalidCpf: number[];
  /** Celular informado mas inválido (ficou sem celular). */
  invalidPhone: number[];
  /** E-mail informado mas inválido (ficou sem e-mail). */
  invalidEmail: number[];
  /** Pessoas criadas (ou que seriam) sem celular. */
  noPhone: number[];
  /** Campo repetido de linha anterior: entrou sem ele. */
  repeated: { row: number; fields: ('email' | 'cpf' | 'phone')[] }[];
  /** Sem e-mail, CPF nem celular válidos: não conseguem entrar, não foram criadas. */
  noAccess: number[];
}

/** Lê e valida o JSON (arquivo ou STAFF_IMPORT_JSON_B64). */
export function readStaffImport(
  file: string | undefined,
  env: Record<string, string | undefined>,
): StaffImportInput {
  let raw: string;
  if (file) raw = readFileSync(file, 'utf8');
  else if (env['STAFF_IMPORT_JSON_B64'])
    raw = Buffer.from(env['STAFF_IMPORT_JSON_B64'], 'base64').toString('utf8');
  else throw new Error('informe --file <caminho.json> ou a variável STAFF_IMPORT_JSON_B64.');
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    throw new Error('JSON inválido.');
  }
  const parsed = staffImportSchema.safeParse(json);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((i) => `  - ${i.path.join('.') || '(raiz)'}: ${i.message}`)
      .join('\n');
    throw new Error(`JSON fora do formato esperado:\n${issues}`);
  }
  return parsed.data;
}

interface Normalized {
  row: number;
  name: string;
  email: string | null;
  cpf: string | null;
  phone: string | null;
}

const clean = (value: string | null | undefined): string => (value ?? '').replace(/\s+/g, ' ').trim();

function isExample(name: string, email: string, cpfDigits: string): boolean {
  return (
    name.toLowerCase() === 'admin' || email.toLowerCase().endsWith('@admin.com') || /^0+$/.test(cpfDigits)
  );
}

/**
 * Cadastra prestadores SEM perfil e BLOQUEADOS, com a senha provisória comum e troca de senha obrigatória.
 * O admin define o perfil e desbloqueia depois. Idempotente (quem já existe por e-mail, CPF ou celular não é tocado).
 * Sem convite, push ou WhatsApp. Só números de linha saem no resultado.
 */
export async function importStaff(
  ctx: Pick<CliContext, 'prisma' | 'passwords' | 'audit'>,
  input: StaffImportInput,
  options: { dryRun: boolean; password: string },
): Promise<StaffImportResult> {
  const { prisma, passwords, audit } = ctx;
  const violation = passwords.policyViolation(options.password);
  if (violation) throw new Error(`STAFF_TEMP_PASSWORD recusada: ${violation}`);

  const result: StaffImportResult = {
    dryRun: options.dryRun,
    created: [],
    existing: [],
    ignored: [],
    invalidCpf: [],
    invalidPhone: [],
    invalidEmail: [],
    noPhone: [],
    repeated: [],
    noAccess: [],
  };

  // ── Normalização e repetidos dentro do arquivo ────────────────────────────────────────────────
  const seen = { email: new Set<string>(), cpf: new Set<string>(), phone: new Set<string>() };
  const rows: Normalized[] = [];
  for (const raw of input.people) {
    const name = clean(raw.name).slice(0, 160);
    const rawEmail = clean(raw.email);
    const rawCpf = (raw.cpf ?? '').replace(/\D/g, '');
    if (name === '' || isExample(name, rawEmail, rawCpf)) {
      result.ignored.push(raw.row);
      continue;
    }
    let email: string | null = null;
    if (rawEmail !== '') {
      const parsed = emailSchema.safeParse(rawEmail);
      if (parsed.success) email = parsed.data;
      else result.invalidEmail.push(raw.row);
    }
    let cpf: string | null = null;
    if (rawCpf !== '') {
      if (isValidCpf(rawCpf)) cpf = rawCpf;
      else result.invalidCpf.push(raw.row);
    }
    let phone: string | null = null;
    if (clean(raw.phone) !== '') {
      phone = normalizeWhatsapp(clean(raw.phone));
      if (!phone) result.invalidPhone.push(raw.row);
    }
    const repeatedFields: ('email' | 'cpf' | 'phone')[] = [];
    for (const [field, value] of [
      ['email', email],
      ['cpf', cpf],
      ['phone', phone],
    ] as const) {
      if (value === null) continue;
      if (seen[field].has(value)) {
        repeatedFields.push(field);
        if (field === 'email') email = null;
        else if (field === 'cpf') cpf = null;
        else phone = null;
      } else seen[field].add(value);
    }
    if (repeatedFields.length > 0) result.repeated.push({ row: raw.row, fields: repeatedFields });
    rows.push({ row: raw.row, name, email, cpf, phone });
  }

  const passwordHash = options.dryRun ? '' : await passwords.hash(options.password);
  const now = new Date();

  try {
    await run();
  } catch (error) {
    if (error instanceof Error && error.message.includes('users_roles_not_empty_chk')) {
      throw new Error(
        'o banco ainda exige ao menos um perfil (users_roles_not_empty_chk): aplique a migration que permite roles vazio para usuário BLOCKED antes de importar. Nada foi gravado.',
      );
    }
    throw error;
  }
  return result;

  async function run(): Promise<void> {
    await prisma.$transaction(
      async (tx) => {
        const emails = rows.flatMap((r) => (r.email ? [r.email] : []));
        const cpfs = rows.flatMap((r) => (r.cpf ? [r.cpf] : []));
        const phones = rows.flatMap((r) => (r.phone ? [r.phone] : []));
        const found = await tx.user.findMany({
          where: { OR: [{ email: { in: emails } }, { cpf: { in: cpfs } }, { whatsapp: { in: phones } }] },
          select: { email: true, cpf: true, whatsapp: true },
        });
        const db = {
          email: new Set(found.flatMap((u) => (u.email ? [u.email.toLowerCase()] : []))),
          cpf: new Set(found.flatMap((u) => (u.cpf ? [u.cpf] : []))),
          phone: new Set(found.flatMap((u) => (u.whatsapp ? [u.whatsapp] : []))),
        };
        for (const r of rows) {
          if (
            (r.email && db.email.has(r.email)) ||
            (r.cpf && db.cpf.has(r.cpf)) ||
            (r.phone && db.phone.has(r.phone))
          ) {
            result.existing.push(r.row);
            continue;
          }
          if (!r.email && !r.cpf && !r.phone) {
            result.noAccess.push(r.row);
            continue;
          }
          if (!r.phone) result.noPhone.push(r.row);
          result.created.push(r.row);
          if (options.dryRun) continue;
          const user = await tx.user.create({
            data: {
              roles: [],
              status: 'BLOCKED',
              blockedAt: now,
              name: r.name,
              displayName: deriveDisplayName(r.name),
              cpf: r.cpf,
              whatsapp: r.phone,
              email: r.email,
              passwordHash,
              mustChangePassword: true,
              temporaryPasswordExpiresAt: null,
              passwordChangedAt: null,
            },
          });
          await audit.record(
            {
              action: 'user.created',
              outcome: 'SUCCESS',
              actor: { label: 'CLI staff-import' },
              entityType: 'user',
              entityId: user.id,
              metadata: { roles: [], teamName: null, source: 'staff-import' },
            },
            tx,
          );
        }
      },
      { timeout: 120_000, maxWait: 30_000 },
    );
  }
}

const list = (rows: number[]): string => (rows.length === 0 ? '-' : rows.join(', '));

/** Resumo SOMENTE com contagens e números de linha. */
export function summarizeStaffImport(r: StaffImportResult): string[] {
  const verb = r.dryRun ? 'criaria (dry-run, nada foi gravado)' : 'criadas';
  return [
    `${verb}: ${r.created.length} pessoa(s) sem perfil, bloqueadas, com troca de senha obrigatória.`,
    `já existiam (não alteradas): ${r.existing.length}. linhas de exemplo/sem nome ignoradas: ${r.ignored.length}${r.ignored.length ? ` (linhas ${list(r.ignored)})` : ''}.`,
    `sem CPF por CPF inválido: ${r.invalidCpf.length} (linhas ${list(r.invalidCpf)}).`,
    `sem celular (ausente, inválido ou repetido): ${r.noPhone.length} (linhas ${list(r.noPhone)}); celular inválido: ${r.invalidPhone.length} (linhas ${list(r.invalidPhone)}).`,
    `e-mail inválido: ${r.invalidEmail.length} (linhas ${list(r.invalidEmail)}).`,
    `campo repetido de linha anterior: ${r.repeated.length} (${r.repeated.map((x) => `linha ${x.row}: ${x.fields.join('+')}`).join('; ') || '-'}).`,
    `NÃO criadas por falta de e-mail, CPF e celular válidos: ${r.noAccess.length} (linhas ${list(r.noAccess)}).`,
  ];
}
