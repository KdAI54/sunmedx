import { createApiApp } from './api/createApiApp.ts';
import { createD1Client, createR2ObjectStore } from './api/db.ts';
import type { RuntimeEnv } from './api/types.ts';

export interface WorkerExecutionContext {
  waitUntil(promise: Promise<unknown>): void;
  passThroughOnException?: () => void;
}

export interface WorkerAssetsBinding {
  fetch(request: Request): Promise<Response>;
}

export interface WorkerEnv extends RuntimeEnv {
  ASSETS?: WorkerAssetsBinding;
}

const apiApp = createApiApp({
  resolveBindings: (rawEnv) => {
    const env = (rawEnv || {}) as WorkerEnv;
    if (!env.DB) {
      throw new Error('D1 binding "DB" is missing in Cloudflare Worker environment.');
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

export default {
  async fetch(request: Request, env: WorkerEnv, ctx: WorkerExecutionContext): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === '/api' || url.pathname.startsWith('/api/')) {
      if (!env?.DB) {
        return new Response(
          JSON.stringify({
            error:
              'Cloudflare D1 database binding "DB" is not configured. Bind your D1 database as DB in Worker Settings -> Bindings.',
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

      return apiApp.fetch(request, env, {
        waitUntil: (promise: Promise<unknown>) => ctx.waitUntil(promise),
        passThroughOnException: () => ctx.passThroughOnException?.(),
        props: {},
      });
    }

    if (env?.ASSETS) {
      return env.ASSETS.fetch(request);
    }

    return new Response('Not Found', { status: 404 });
  },
};
