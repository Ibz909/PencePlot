import { explainInsight } from '../../src/shared/finance/insightExplanation';
import { worthALook } from '../../src/shared/finance/insights';
import { generateDemoData } from '../../src/shared/demo/demoData';
import { ask } from './ai/assistant/ask';
import { lookupContext } from './ai/assistant/lookups';
import { createMockProvider } from './ai/mockProvider';
import { generateExplanation } from './ai/tasks/explain';
import { generateInsights, insightFacts } from './ai/tasks/insights';
import { parseTransaction } from './ai/tasks/parseTransaction';
import type { createApp } from './app';
import type { Bindings } from './env';
import { accountsOf, changesSince, newLink, simulateActivity } from './services/bank/simulatedBank';
import type { DemoStoreApi } from './store/types';

const ORIGIN = 'https://warm-up.invalid';
/** Any fixed time will do: the demo is generated around it. The clock doesn't run while a Worker starts. */
const NOW = new Date('2026-11-15T12:00:00.000Z');
const TODAY = '2026-11-15';

const unused = () => Promise.reject(new Error('The warm-up has no store'));
const noStore: DemoStoreApi = {
  hit: unused,
  countToday: unused,
  startAi: unused,
  settleAi: unused,
  get: unused,
  put: unused,
  delete: unused,
};

/** The live settings with nothing behind them: no AI, no store and no secret. */
const ENV: Bindings = {
  ENVIRONMENT: 'production',
  ALLOWED_ORIGINS: ORIGIN,
  AI_ENABLED: 'false',
  STORE: { getByName: () => noStore },
};

/**
 * Cloudflare refuses to create a response with a body while a Worker
 * starts, and every answer has one. Swaps in a version that leaves the body
 * out, so a request can run to its end, and always puts the real one back.
 * No visitor's request can be running: the Worker hasn't started.
 */
async function withoutBodies<T>(run: () => Promise<T>): Promise<T> {
  const RealResponse = globalThis.Response;
  globalThis.Response = class extends RealResponse {
    constructor(_body?: BodyInit | null, init?: ResponseInit) {
      super(null, init);
    }
  };
  try {
    return await run();
  } finally {
    globalThis.Response = RealResponse;
  }
}

type App = ReturnType<typeof createApp>;

/**
 * Runs the main paths once while the Worker starts. The first run of any
 * code is by far the slowest (the framework builds its routes and Zod its
 * checks), and on the free plan a request may use only 10 ms of CPU, while
 * starting up has a limit of its own (1 second). Without this, the first
 * visitor after a quiet spell pays for all of it.
 *
 * Fictional data only, and nothing leaves the Worker: Cloudflare forbids
 * network calls, timers and random values here anyway. Requests with a body
 * can't be practised for the same reason. A step that fails is
 * skipped, so this can never stop the Worker from starting. Returns the
 * names of any skipped steps, for tests.
 */
export async function warmUp(app: App): Promise<string[]> {
  const call = async (path: string) => {
    const request = new Request(`${ORIGIN}/api/v1${path}`, { headers: { Origin: ORIGIN } });
    const response = await app.fetch(request, ENV);
    if (!response.ok) throw new Error(`${path} answered ${String(response.status)}`);
  };
  const mock = createMockProvider();
  const demo = generateDemoData(NOW);

  const steps: Record<string, () => unknown> = {
    health: () => call('/health'),
    summary: () => call('/demo/summary'),
    insights: () => call('/ai/insights'),
    'Month in brief': () => {
      const { facts, figures } = insightFacts(demo.transactions, '2026-11', TODAY);
      return generateInsights(mock, facts, figures);
    },
    'Why?': async () => {
      for (const item of worthALook(demo.transactions, '2026-11', TODAY)) {
        await generateExplanation(mock, explainInsight(demo.transactions, item, TODAY));
      }
    },
    Ask: () => ask(mock, 'How much did I spend?', [], lookupContext(demo, NOW)),
    'Describe it': () => parseTransaction(mock, 'Coffee at Blue Cup £3.50', TODAY),
    bank: () => {
      const link = newLink(1, 'link_warm-up', NOW);
      accountsOf(link);
      changesSince(link, null);
      simulateActivity(link, NOW);
    },
  };

  return withoutBodies(async () => {
    const skipped: string[] = [];
    for (const [name, step] of Object.entries(steps)) {
      try {
        await step();
      } catch {
        skipped.push(name);
      }
    }
    return skipped;
  });
}
