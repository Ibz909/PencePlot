import { createApp } from './app';
import { consoleLogger } from './lib/logger';
import { warmUp } from './warmUp';

/** The Durable Object class, which Cloudflare finds by its exported name. */
export { DemoStore } from './store/demoStore';

let starting = true;

/** The Worker's entry point: Cloudflare calls `fetch` for every request. */
const app = createApp({
  logger: (entry) => {
    if (!starting) consoleLogger(entry);
  },
  newRequestId: () => (starting ? 'warm-up' : crypto.randomUUID()),
});

const skipped = await warmUp(app);
// Names of steps only. Expected to be empty: anything here starts cold.
if (skipped.length > 0) console.warn(JSON.stringify({ warmUpSkipped: skipped }));
starting = false;

export default app;
