import { z } from '@hono/zod-openapi';

/** The error envelope, described once for the OpenAPI document. */
export const ErrorSchema = z
  .object({
    error: z.object({
      code: z.string().openapi({ example: 'VALIDATION_FAILED' }),
      message: z.string(),
      requestId: z.string().openapi({ example: '6f1c2b0e-7a54-4c1e-9d1f-0d3b8a7e9c21' }),
      details: z.array(z.object({ path: z.string(), message: z.string() })).optional(),
    }),
  })
  .openapi('Error');

export const errorResponses = {
  400: { description: 'Invalid input', content: { 'application/json': { schema: ErrorSchema } } },
  403: {
    description: 'Not from the PencePlot site (AI and bank routes, once deployed)',
    content: { 'application/json': { schema: ErrorSchema } },
  },
  429: {
    description: 'Too many requests',
    content: { 'application/json': { schema: ErrorSchema } },
  },
  500: { description: 'Server error', content: { 'application/json': { schema: ErrorSchema } } },
} as const;
