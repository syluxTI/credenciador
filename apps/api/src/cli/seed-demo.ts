import { runCli } from './context.js';
import { runSeedDemo } from './lib/seed-demo.js';

await runCli('seed-demo', async (ctx) => {
  await runSeedDemo(ctx);
});
