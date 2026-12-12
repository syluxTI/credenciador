import { loadEnvFile, EnvValidationError } from '../config/env.js';
import { buildTestDataContext } from './lib/test-data/context.js';
import { purgeOrders, summarizeOrdersPurge } from './lib/orders-purge.js';

const USAGE = `uso: node dist/cli/orders-purge.js --dry-run
     node dist/cli/orders-purge.js --confirm
     remove TODAS as vendas (pedidos) do evento padrão e o que pende delas`;

async function main(): Promise<void> {
  loadEnvFile();
  const flags = process.argv.slice(2);
  const confirm = flags.includes('--confirm');
  const dryRun = flags.includes('--dry-run');
  if (!confirm && !dryRun) throw new Error(`exige --confirm (ou --dry-run).\n${USAGE}`);
  const ctx = buildTestDataContext(process.env, { needsQrSecret: false });
  try {
    await ctx.prisma.$connect();
    const result = await purgeOrders(ctx, { dryRun: !confirm || dryRun });
    for (const line of summarizeOrdersPurge(result)) console.log(`[orders-purge] ${line}`);
  } finally {
    await ctx.prisma.$disconnect();
  }
}

try {
  await main();
} catch (error) {
  if (error instanceof EnvValidationError) console.error(`[orders-purge] ${error.message}`);
  else console.error('[orders-purge] falhou:', error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
