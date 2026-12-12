import { type CliContext } from './context.js';
import { loadEnvFile, EnvValidationError } from '../config/env.js';
import { buildTestDataContext } from './lib/test-data/context.js';
import { removeTestData } from './lib/test-data/remove.js';
import { seedTestData } from './lib/test-data/seed.js';
import { seedTestCustomer } from './lib/test-data/seed-customer.js';
import { FLOW_DEFAULT_CUSTOMERS, logSeedFlow, seedFlowTestData } from './lib/test-data/seed-flow.js';

const USAGE = `uso: node dist/cli/test-data.js seed --confirm
     node dist/cli/test-data.js seed-customer --confirm   (só 1 cliente de teste com ingresso)
     node dist/cli/test-data.js seed-flow --dry-run|--confirm [--customers 30]   (1 conta por função + clientes pendentes)
     node dist/cli/test-data.js remove --confirm
     node dist/cli/test-data.js remove --dry-run
     opção do remove: --customers-only (só participantes de teste e as vendas deles; mantém a equipe de teste, produtos, metas e cronograma)`;

loadEnvFile();
const [command, ...flags] = process.argv.slice(2);
const confirm = flags.includes('--confirm');
const dryRun = flags.includes('--dry-run');

async function main(): Promise<void> {
  if (command !== 'seed' && command !== 'seed-customer' && command !== 'seed-flow' && command !== 'remove') {
    throw new Error(`comando inválido.\n${USAGE}`);
  }
  if ((command === 'seed' || command === 'seed-customer') && !confirm) throw new Error(`o ${command} exige --confirm.\n${USAGE}`);
  if (command === 'seed-flow' && !confirm && !dryRun) throw new Error(`o seed-flow exige --confirm (ou --dry-run).\n${USAGE}`);
  if (command === 'remove' && !confirm && !dryRun) throw new Error(`o remove exige --confirm (ou --dry-run).\n${USAGE}`);
  const ctx: CliContext = buildTestDataContext(process.env, { needsQrSecret: command !== 'remove' });
  try {
    await ctx.prisma.$connect();
    if (command === 'seed') await seedTestData(ctx, process.env['TEST_DATA_PASSWORD'] ?? '');
    else if (command === 'seed-customer') await seedTestCustomer(ctx);
    else if (command === 'seed-flow') {
      const index = flags.indexOf('--customers');
      const customers = index >= 0 ? Number(flags[index + 1]) : FLOW_DEFAULT_CUSTOMERS;
      const password = process.env['TEST_DATA_PASSWORD'] ?? '';
      logSeedFlow(await seedFlowTestData(ctx, password, { customers, dryRun: !confirm || dryRun }));
    }
    else await removeTestData(ctx, { dryRun, customersOnly: flags.includes('--customers-only') });
  } finally {
    await ctx.prisma.$disconnect();
  }
}

try {
  await main();
} catch (error) {
  if (error instanceof EnvValidationError) console.error(`[test-data] ${error.message}`);
  else console.error('[test-data] falhou:', error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
