import { loadEnvFile, EnvValidationError } from '../config/env.js';
import { buildTestDataContext } from './lib/test-data/context.js';
import { readCatalog, replaceCatalog, summarizeCatalogReplace } from './lib/catalog-replace.js';

const USAGE = `uso: node dist/cli/catalog-replace.js --dry-run [--file <cardapio.json>]
     node dist/cli/catalog-replace.js --confirm [--file <cardapio.json>]
     entrada: --file ou a variável CATALOG_JSON_B64 (JSON em base64)`;

async function main(): Promise<void> {
  loadEnvFile();
  const flags = process.argv.slice(2);
  const confirm = flags.includes('--confirm');
  const dryRun = flags.includes('--dry-run');
  const fileIndex = flags.indexOf('--file');
  const file = fileIndex >= 0 ? flags[fileIndex + 1] : undefined;
  if (fileIndex >= 0 && !file) throw new Error(`--file exige um caminho.\n${USAGE}`);
  if (!confirm && !dryRun) throw new Error(`exige --confirm (ou --dry-run).\n${USAGE}`);
  const input = readCatalog(file, process.env);
  const ctx = buildTestDataContext(process.env, { needsQrSecret: false });
  try {
    await ctx.prisma.$connect();
    const result = await replaceCatalog(ctx, input, { dryRun: !confirm || dryRun });
    for (const line of summarizeCatalogReplace(result)) console.log(`[catalog-replace] ${line}`);
  } finally {
    await ctx.prisma.$disconnect();
  }
}

try {
  await main();
} catch (error) {
  if (error instanceof EnvValidationError) console.error(`[catalog-replace] ${error.message}`);
  else console.error('[catalog-replace] falhou:', error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
