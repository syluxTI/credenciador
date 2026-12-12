import { runBootstrap } from './lib/bootstrap.js';
import { runCli } from './context.js';

await runCli('bootstrap', async (ctx) => {
  await runBootstrap(ctx);
});
