import { deriveDisplayName, isValidCpf, normalizeKey, normalizeWhatsapp, onlyDigits } from '@credenciador/shared';
import type { Event } from '../../generated/prisma/client.js';
import type { CliContext } from '../context.js';
import { DEFAULT_MESSAGE_TEMPLATES } from './message-templates.js';

const log = (message: string): void => console.log(`[bootstrap] ${message}`);

export function slugify(input: string): string {
  return normalizeKey(input).replace(/\s+/g, '-').slice(0, 80) || 'evento';
}

export interface BootstrapResult {
  event: 'created' | 'promoted' | 'existing';
  admin: 'created' | 'existing' | 'skipped';
  /** Modelos de WhatsApp criados nesta execução (os existentes nunca são sobrescritos). */
  templates: number;
}

/** Falta de variável: em produção é erro; no ambiente local o passo é pulado com aviso. */
function missing(ctx: CliContext, names: string[], what: string): boolean {
  if (ctx.config.isProduction) {
    throw new Error(`Variáveis obrigatórias em produção para ${what}: ${names.join(', ')}.`);
  }
  log(`pulando ${what}: defina ${names.join(', ')} para criá-lo.`);
  return true;
}

/** Garante o evento padrão. Nunca altera um evento existente. */
export async function ensureDefaultEvent(
  ctx: CliContext,
): Promise<{ event: Event | null; outcome: BootstrapResult['event'] }> {
  const { prisma, env } = ctx;
  const existing = await prisma.event.findFirst({ where: { isDefault: true } });
  if (existing) return { event: existing, outcome: 'existing' };

  if (!env.EVENT_NAME && missing(ctx, ['EVENT_NAME'], 'o evento padrão'))
    return { event: null, outcome: 'existing' };
  const name = env.EVENT_NAME as string;
  const slug = env.EVENT_SLUG ?? slugify(name);

  const sameSlug = await prisma.event.findUnique({ where: { slug } });
  if (sameSlug) {
    // Já existe um evento com este slug, só não é o padrão: promove (não altera nenhum outro campo).
    const promoted = await prisma.event.update({ where: { id: sameSlug.id }, data: { isDefault: true } });
    log(`evento "${promoted.name}" definido como padrão.`);
    return { event: promoted, outcome: 'promoted' };
  }
  const created = await prisma.event.create({
    data: { name, slug, timezone: env.EVENT_TIMEZONE, status: 'ACTIVE', isDefault: true },
  });
  log(`evento padrão criado: "${created.name}" (${created.slug}).`);
  return { event: created, outcome: 'created' };
}

/** Garante um admin ativo. Nunca sobrescreve pessoas existentes. CPF e WhatsApp são opcionais (o e-mail continua valendo). */
export async function ensureAdmin(ctx: CliContext): Promise<BootstrapResult['admin']> {
  const { prisma, env, passwords, audit } = ctx;
  const activeAdmin = await prisma.user.findFirst({ where: { roles: { has: 'ADMIN' }, status: 'ACTIVE' } });
  if (activeAdmin) return 'existing';

  const required = ['ADMIN_EMAIL', 'ADMIN_NAME', 'ADMIN_INITIAL_PASSWORD'].filter(
    (name) => !env[name as keyof typeof env],
  );
  if (required.length > 0) {
    missing(ctx, required, 'o administrador inicial');
    return 'skipped';
  }
  const email = env.ADMIN_EMAIL as string;
  const name = env.ADMIN_NAME as string;
  const password = env.ADMIN_INITIAL_PASSWORD as string;

  const cpf = env.ADMIN_CPF ? onlyDigits(env.ADMIN_CPF) : null;
  if (cpf !== null && !isValidCpf(cpf)) throw new Error('ADMIN_CPF inválido.');
  const whatsapp = env.ADMIN_WHATSAPP ? normalizeWhatsapp(env.ADMIN_WHATSAPP) : null;
  if (env.ADMIN_WHATSAPP && !whatsapp) throw new Error('ADMIN_WHATSAPP inválido (inclua o DDD).');

  const clash = await prisma.user.findFirst({
    where: { OR: [{ email }, ...(cpf ? [{ cpf }] : []), ...(whatsapp ? [{ whatsapp }] : [])] },
  });
  if (clash) {
    throw new Error(
      `Já existe uma pessoa com este e-mail, CPF ou WhatsApp (status ${clash.status}); nada foi alterado. Ajuste as variáveis ADMIN_* ou reative a pessoa.`,
    );
  }
  passwords.validatePolicy(password, { email, name, document: cpf });

  await prisma.$transaction(async (tx) => {
    const admin = await tx.user.create({
      data: {
        roles: ['ADMIN'],
        status: 'ACTIVE',
        name,
        displayName: deriveDisplayName(name),
        email,
        cpf,
        whatsapp,
        passwordHash: await passwords.hash(password),
        mustChangePassword: true, // a senha inicial vem de variável de ambiente: troca obrigatória no primeiro login
      },
    });
    await audit.record(
      {
        action: 'user.created',
        outcome: 'SUCCESS',
        actor: { label: 'bootstrap' },
        entityType: 'user',
        entityId: admin.id,
        metadata: { roles: ['ADMIN'], source: 'bootstrap' },
      },
      tx,
    );
  });
  log(`admin inicial criado (${email}); a troca de senha é obrigatória no primeiro acesso.`);
  return 'created';
}

/** Cria os modelos de WhatsApp do doc 09 que ainda não existem (pelo nome). Nunca altera os existentes. */
export async function ensureMessageTemplates(ctx: CliContext): Promise<number> {
  const { prisma } = ctx;
  const existing = new Set((await prisma.messageTemplate.findMany({ select: { name: true } })).map((t) => t.name));
  let created = 0;
  for (const [index, template] of DEFAULT_MESSAGE_TEMPLATES.entries()) {
    if (existing.has(template.name)) continue;
    await prisma.messageTemplate.create({ data: { ...template, sortOrder: index + 1 } });
    created += 1;
  }
  if (created > 0) log(`${created} modelo(s) de WhatsApp criado(s).`);
  return created;
}

/** Comando `bootstrap`: idempotente; pode rodar a cada subida do contêiner. */
export async function runBootstrap(ctx: CliContext): Promise<BootstrapResult> {
  const { outcome } = await ensureDefaultEvent(ctx);
  const admin = await ensureAdmin(ctx);
  const templates = await ensureMessageTemplates(ctx);
  if (outcome === 'existing' && admin === 'existing' && templates === 0)
    log('nada a fazer: evento padrão, admin e modelos de WhatsApp já existem.');
  return { event: outcome, admin, templates };
}
