import { loadEnvFile, EnvValidationError } from '../config/env.js';
import { buildTestDataContext } from './lib/test-data/context.js';
import { setAllSeller, summarizeSetSeller } from './lib/staff-set-seller.js';

const USAGE = `uso: node dist/cli/staff-set-seller.js --dry-run
     node dist/cli/staff-set-seller.js --confirm`;

async function main(): Promise<void> {
  loadEnvFile();
  const flags = process.argv.slice(2);
  const confirm = flags.includes('--confirm');
  const dryRun = flags.includes('--dry-run');
  if (!confirm && !dryRun) throw new Error(`exige --confirm (ou --dry-run).\n${USAGE}`);
  const ctx = buildTestDataContext(process.env, { needsQrSecret: false });
  try {
    await ctx.prisma.$connect();
    const result = await setAllSeller(ctx, { dryRun: !confirm || dryRun });
    for (const line of summarizeSetSeller(result)) console.log(`[staff-set-seller] ${line}`);
  } finally {
    await ctx.prisma.$disconnect();
  }
}

try {
  await main();
} catch (error) {
  if (error instanceof EnvValidationError) console.error(`[staff-set-seller] ${error.message}`);
  else console.error('[staff-set-seller] falhou:', error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
