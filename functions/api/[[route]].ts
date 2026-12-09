import { createApiApp } from '../../src/api/createApiApp.ts';
import { createD1Client, createR2ObjectStore } from '../../src/api/db.ts';
import type { RuntimeEnv } from '../../src/api/types.ts';

export interface PagesExecutionContext {
  waitUntil(promise: Promise<unknown>): void;
  passThroughOnException?: () => void;
}

export interface PagesEventContext extends PagesExecutionContext {
  request: Request;
  env: RuntimeEnv;
  params: Record<string, string | string[]>;
}

const apiApp = createApiApp({
  resolveBindings: (rawEnv) => {
    const env = (rawEnv || {}) as RuntimeEnv;
    if (!env.DB) {
      throw new Error('D1 binding "DB" is missing in Cloudflare Pages environment.');
    }
    return {
      db: createD1Client(env.DB),
      store: createR2ObjectStore(env.BUCKET),
      env: {
        ...env,
        RUNTIME_KIND: 'cloudflare',
      },
    };
  },
});

export async function onRequest(context: PagesEventContext): Promise<Response> {
  if (!context.env?.DB) {
    return new Response(
      JSON.stringify({
        error:
          'Cloudflare D1 database binding "DB" is not configured. Bind your D1 database as DB in Cloudflare Pages Settings -> Functions.',
      }),
      {
        status: 503,
        headers: {
          'Content-Type': 'application/json',
          'X-Content-Type-Options': 'nosniff',
        },
      }
    );
  }

  return apiApp.fetch(context.request, context.env, {
    waitUntil: (promise: Promise<unknown>) => context.waitUntil(promise),
    passThroughOnException: () => context.passThroughOnException?.(),
    props: {},
  });
}
