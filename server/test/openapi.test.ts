import { describe, expect, it } from 'vitest';
import { setup } from './helpers';

interface OpenApiDocument {
  openapi: string;
  info: { title: string; version: string };
  paths: Record<string, Record<string, { responses: Record<string, unknown> }>>;
  components: { schemas: Record<string, unknown> };
}

describe('GET /api/v1/openapi.json', () => {
  it('describes exactly the routes the API serves', async () => {
    const { call } = setup();
    const response = await call('/api/v1/openapi.json');
    const doc = await response.json<OpenApiDocument>();

    expect(response.status).toBe(200);
    expect(doc.openapi).toBe('3.1.0');
    expect(doc.info).toMatchObject({ title: 'PencePlot API', version: '0.1.0' });
    expect(Object.keys(doc.paths).sort()).toEqual([
      '/api/v1/ai/ask',
      '/api/v1/ai/categorise',
      '/api/v1/ai/explain',
      '/api/v1/ai/insights',
      '/api/v1/ai/parse-transaction',
      '/api/v1/bank/accounts',
      '/api/v1/bank/events',
      '/api/v1/bank/link',
      '/api/v1/bank/sandbox/simulate',
      '/api/v1/bank/transactions/sync',
      '/api/v1/demo/summary',
      '/api/v1/health',
      '/api/v1/webhooks/bank',
    ]);
    expect(Object.keys(doc.paths['/api/v1/bank/link'] ?? {}).sort()).toEqual(['delete', 'post']);
    expect(Object.keys(doc.paths['/api/v1/demo/summary'] ?? {})).toEqual(['get']);
    expect(Object.keys(doc.components.schemas).sort()).toEqual([
      'AskAnswer',
      'AskRequest',
      'BankAccount',
      'BankAccounts',
      'BankEvent',
      'BankEvents',
      'BankLink',
      'BankSimulation',
      'BankSync',
      'BankSyncRequest',
      'BankTransaction',
      'CategoriseRequest',
      'CategorySuggestion',
      'DemoExplanation',
      'DemoInsights',
      'DemoSummary',
      'Error',
      'Health',
      'LookupResult',
      'ParseTransactionRequest',
      'ParsedTransaction',
      'WebhookReceipt',
    ]);
    expect(Object.keys(doc.paths['/api/v1/ai/parse-transaction'] ?? {})).toEqual(['post']);
    expect(Object.keys(doc.paths['/api/v1/ai/parse-transaction']?.post?.responses ?? {})).toContain(
      '503',
    );
    expect(Object.keys(doc.paths['/api/v1/demo/summary']?.get?.responses ?? {})).toEqual(
      expect.arrayContaining(['200', '400', '429', '500']),
    );
  });
});
