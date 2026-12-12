import { loadEnvFile, EnvValidationError } from '../config/env.js';
import { buildTestDataContext } from './lib/test-data/context.js';
import { backfillPaymentReview, summarizePaymentReviewBackfill } from './lib/payment-review-backfill.js';

const USAGE = `uso: node dist/cli/payment-review-backfill.js --dry-run
     node dist/cli/payment-review-backfill.js --confirm
     devolve as vendas pagas (PAID/CONTRACT_SIGNED) do evento padrão para a aprovação do pagamento`;

async function main(): Promise<void> {
  loadEnvFile();
  const flags = process.argv.slice(2);
  const confirm = flags.includes('--confirm');
  const dryRun = flags.includes('--dry-run');
  if (!confirm && !dryRun) throw new Error(`exige --confirm (ou --dry-run).\n${USAGE}`);
  const ctx = buildTestDataContext(process.env, { needsQrSecret: false });
  try {
    await ctx.prisma.$connect();
    const result = await backfillPaymentReview(ctx, { dryRun: !confirm || dryRun });
    for (const line of summarizePaymentReviewBackfill(result)) console.log(`[payment-review-backfill] ${line}`);
  } finally {
    await ctx.prisma.$disconnect();
  }
}

try {
  await main();
} catch (error) {
  if (error instanceof EnvValidationError) console.error(`[payment-review-backfill] ${error.message}`);
  else console.error('[payment-review-backfill] falhou:', error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
