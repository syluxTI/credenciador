import { type CliContext } from './context.js';
import { loadEnvFile, EnvValidationError } from '../config/env.js';
import { buildTestDataContext } from './lib/test-data/context.js';
import { loadEventData, summarize } from './lib/event-data/load.js';
import { readEventData } from './lib/event-data/read.js';

const USAGE = `uso: node dist/cli/event-data.js load --file <caminho.json> --confirm
     node dist/cli/event-data.js load --confirm          (JSON em base64 na variável EVENT_DATA_JSON_B64)
     node dist/cli/event-data.js load --file <...> --dry-run
     opção: --overwrite-knowledge (substitui a base da Atena existente)`;

async function main(): Promise<void> {
  loadEnvFile();
  const [command, ...flags] = process.argv.slice(2);
  const confirm = flags.includes('--confirm');
  const dryRun = flags.includes('--dry-run');
  const fileIndex = flags.indexOf('--file');
  const file = fileIndex >= 0 ? flags[fileIndex + 1] : undefined;
  if (command !== 'load') throw new Error(`comando inválido.\n${USAGE}`);
  if (fileIndex >= 0 && !file) throw new Error(`--file exige um caminho.\n${USAGE}`);
  if (!confirm && !dryRun) throw new Error(`o load exige --confirm (ou --dry-run).\n${USAGE}`);
  const data = readEventData(file, process.env);
  const ctx: CliContext = buildTestDataContext(process.env, { needsQrSecret: false });
  try {
    await ctx.prisma.$connect();
    const result = await loadEventData(ctx, data, {
      dryRun,
      overwriteKnowledge: flags.includes('--overwrite-knowledge'),
    });
    for (const line of summarize(result, dryRun)) console.log(`[event-data] ${line}`);
  } finally {
    await ctx.prisma.$disconnect();
  }
}

try {
  await main();
} catch (error) {
  if (error instanceof EnvValidationError) console.error(`[event-data] ${error.message}`);
  else console.error('[event-data] falhou:', error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
