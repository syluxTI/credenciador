import { runCli } from './context.js';
import { runRetention } from './lib/retention.js';

await runCli('retention', async (ctx) => {
  const result = await runRetention(ctx);
  console.log('[retention] concluído:');
  for (const [item, count] of Object.entries(result)) console.log(`  - ${item}: ${count}`);
});
