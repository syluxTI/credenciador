import { loadEnvFile, EnvValidationError } from '../config/env.js';
import { buildTestDataContext } from './lib/test-data/context.js';
import { importStaff, readStaffImport, summarizeStaffImport } from './lib/staff-import.js';

const USAGE = `uso: node dist/cli/staff-import.js --dry-run [--file <caminho.json>]
     node dist/cli/staff-import.js --confirm [--file <caminho.json>]
     entrada: --file ou a variável STAFF_IMPORT_JSON_B64 (JSON em base64); senha provisória: STAFF_TEMP_PASSWORD`;

async function main(): Promise<void> {
  loadEnvFile();
  const flags = process.argv.slice(2);
  const confirm = flags.includes('--confirm');
  const dryRun = flags.includes('--dry-run');
  const fileIndex = flags.indexOf('--file');
  const file = fileIndex >= 0 ? flags[fileIndex + 1] : undefined;
  if (fileIndex >= 0 && !file) throw new Error(`--file exige um caminho.\n${USAGE}`);
  if (!confirm && !dryRun) throw new Error(`a importação exige --confirm (ou --dry-run).\n${USAGE}`);
  const password = process.env['STAFF_TEMP_PASSWORD'] ?? '';
  if (password === '') throw new Error(`defina a variável STAFF_TEMP_PASSWORD.\n${USAGE}`);
  const input = readStaffImport(file, process.env);
  const ctx = buildTestDataContext(process.env, { needsQrSecret: false });
  try {
    await ctx.prisma.$connect();
    const result = await importStaff(ctx, input, { dryRun: !confirm || dryRun, password });
    for (const line of summarizeStaffImport(result)) console.log(`[staff-import] ${line}`);
  } finally {
    await ctx.prisma.$disconnect();
  }
}

try {
  await main();
} catch (error) {
  if (error instanceof EnvValidationError) console.error(`[staff-import] ${error.message}`);
  else console.error('[staff-import] falhou:', error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
