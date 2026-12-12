import { runCli } from './context.js';
import { repairCredentials } from './lib/credentials.js';

await runCli('credentials-repair', async (ctx) => {
  const result = await repairCredentials(ctx);
  console.log(`[credentials-repair] emitidas: ${result.issued} · hash do código regravado: ${result.rehashed}`);
});
