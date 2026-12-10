import { createApiApp } from './api/createApiApp.ts';
import { createD1BlobObjectStore } from './api/d1BlobStore.ts';
import { createD1Client, createR2ObjectStore } from './api/db.ts';
import type { D1Database, RuntimeEnv } from './api/types.ts';
import { INIT_D1_SQL } from './db/initSql.ts';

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

const DEFAULT_ADMIN_HASH =
  'pbkdf2$100000$09d76ccbd216a93e54ac72ee359b7215$dff687dfa24c755fe2f3bd6c424548842acbfdf750665ba10e7768d76afe5437';

let isD1Initialized = false;

async function ensureD1Initialized(db: D1Database): Promise<void> {
  if (isD1Initialized) return;
  try {
    const table = await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='users'").first();
    if (!table) {
      console.log('D1 tables not found. Automatically running initial schema & seed migration...');
      await db.exec(INIT_D1_SQL);
      console.log('D1 initial schema & seed migration completed successfully!');
    } else {
      // Ensure app_blobs table exists for media uploads
      await db.exec(`
        CREATE TABLE IF NOT EXISTS app_blobs (
          key TEXT PRIMARY KEY,
          content_type TEXT NOT NULL,
          data_base64 TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
      `);
      // Ensure super admin has valid password hash if it was seeded with empty string
      const admin = await db
        .prepare("SELECT password_hash FROM users WHERE email = 'krishnadigitalai@gmail.com'")
        .first<{ password_hash: string }>();
      if (admin && !admin.password_hash) {
        await db
          .prepare("UPDATE users SET password_hash = ? WHERE email = 'krishnadigitalai@gmail.com'")
          .bind(DEFAULT_ADMIN_HASH)
          .run();
      }
    }
    isD1Initialized = true;
  } catch (err) {
    console.error('Error in D1 auto-initialization check:', err);
  }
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
      await ensureD1Initialized(env.DB);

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
