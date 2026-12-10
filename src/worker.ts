import { createApiApp } from './api/createApiApp.ts';
import { createD1BlobObjectStore } from './api/d1BlobStore.ts';
import { createD1Client, createR2ObjectStore } from './api/db.ts';
import type { D1Database, RuntimeEnv } from './api/types.ts';
import { ensureD1Bootstrap } from './db/initSql.ts';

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
    const dbClient = createD1Client(env.DB);
    // Automatically use D1 blob storage if R2 bucket binding BUCKET is not attached
    const store = env.BUCKET ? createR2ObjectStore(env.BUCKET) : createD1BlobObjectStore(dbClient);
    return {
      db: dbClient,
      store,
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

      // Auto-bootstrap D1 schema & seeds if database is fresh
      await ensureD1Bootstrap(env.DB).catch((err) => {
        console.error('ensureD1Bootstrap error in worker:', err);
      });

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
