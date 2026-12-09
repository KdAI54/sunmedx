import { Hono } from 'hono';
import { registerCmmsRoutes } from './routesCmms.ts';
import { registerPublicAndPlatformRoutes, type PublicPlatformOptions } from './routesPublicAndPlatform.ts';
import type { ApiContextVars, DbClient, ObjectStore, RuntimeEnv } from './types.ts';

export interface CreateApiAppOptions extends PublicPlatformOptions {
  resolveBindings: (rawEnv: unknown) => {
    db: DbClient;
    store: ObjectStore;
    env: RuntimeEnv;
  };
}

export function createApiApp(options: CreateApiAppOptions) {
  const root = new Hono<{ Variables: ApiContextVars }>();

  // Inject runtime bindings (Cloudflare D1/R2 or Node SQLite/local disk) and global error guard
  root.use('*', async (c, next) => {
    try {
      const bindings = options.resolveBindings(c.env);
      c.set('db', bindings.db);
      c.set('store', bindings.store);
      c.set('env', bindings.env);
      await next();
    } catch (err) {
      console.error('Unhandled API Error:', err);
      return c.json(
        {
          error: err instanceof Error ? err.message : 'Internal Server Error',
        },
        500
      );
    }
  });

  // Baseline security headers & origin-aware CORS
  root.use('/api/*', async (c, next) => {
    const env = c.get('env');
    const allowedOrigins = new Set<string>(
      (env.CORS_ALLOWED_ORIGINS || '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
    );
    if (env.APP_URL) {
      try {
        allowedOrigins.add(new URL(env.APP_URL).origin);
      } catch {
        // Ignore malformed APP_URL
      }
    }

    const origin = c.req.header('origin');
    const host = c.req.header('host');
    if (origin) {
      let isAllowed = allowedOrigins.has(origin);
      if (!isAllowed && host) {
        try {
          isAllowed = new URL(origin).host === host;
        } catch {
          isAllowed = false;
        }
      }
      if (isAllowed) {
        c.header('Access-Control-Allow-Origin', origin);
        c.header('Vary', 'Origin');
      }
    }
    c.header('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
    c.header('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    c.header('X-Content-Type-Options', 'nosniff');
    c.header('Referrer-Policy', 'strict-origin-when-cross-origin');
    c.header('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    c.header('X-DNS-Prefetch-Control', 'off');

    if (c.req.method === 'OPTIONS') {
      return c.body(null, 204);
    }
    await next();
  });

  const v1 = new Hono<{ Variables: ApiContextVars }>();
  registerPublicAndPlatformRoutes(v1, {
    legacyVerifyPassword: options.legacyVerifyPassword,
  });
  registerCmmsRoutes(v1);

  root.route('/api/v1', v1);
  root.all('/api/*', (c) => c.json({ error: 'API endpoint not found' }, 404));

  return root;
}
