import 'dotenv/config';
import http from 'node:http';
import path from 'node:path';
import express from 'express';
import { createServer as createViteServer } from 'vite';
import { createApiApp } from './src/api/createApiApp.ts';
import type { RuntimeEnv } from './src/api/types.ts';
import { initSchemaAndSeed, verifyPassword } from './src/db/database.ts';
import { createLocalMediaStore, createNodeSqliteClient } from './src/db/nodeAdapters.ts';
import { runBackgroundChecks } from './src/server/cronService.ts';

function readNodeRuntimeEnv(): RuntimeEnv {
  return {
    RUNTIME_KIND: 'node',
    APP_URL: process.env.APP_URL,
    CORS_ALLOWED_ORIGINS: process.env.CORS_ALLOWED_ORIGINS,
    SESSION_SECRET: process.env.SESSION_SECRET,
    SUNMEDX_ADMIN_PASSCODE: process.env.SUNMEDX_ADMIN_PASSCODE,
    BREVO_API_KEY: process.env.BREVO_API_KEY,
    RESEND_API_KEY: process.env.RESEND_API_KEY,
    LEAD_ALERT_TO_EMAIL: process.env.LEAD_ALERT_TO_EMAIL,
    LEAD_ALERT_FROM_EMAIL: process.env.LEAD_ALERT_FROM_EMAIL,
    RAZORPAY_KEY_ID: process.env.RAZORPAY_KEY_ID,
    RAZORPAY_KEY_SECRET: process.env.RAZORPAY_KEY_SECRET,
    RAZORPAY_WEBHOOK_SECRET: process.env.RAZORPAY_WEBHOOK_SECRET,
    STRIPE_PUBLISHABLE_KEY: process.env.STRIPE_PUBLISHABLE_KEY,
    STRIPE_SECRET_KEY: process.env.STRIPE_SECRET_KEY,
    STRIPE_WEBHOOK_SECRET: process.env.STRIPE_WEBHOOK_SECRET,
  };
}

async function readIncomingBody(req: express.Request): Promise<Uint8Array | undefined> {
  if (req.method === 'GET' || req.method === 'HEAD') {
    return undefined;
  }
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  if (chunks.length === 0) return undefined;
  return new Uint8Array(Buffer.concat(chunks));
}

async function startServer() {
  initSchemaAndSeed();

  // Initial background SLA/PM/Calibration/Contract sweep + periodic 5-min check
  runBackgroundChecks();
  setInterval(() => {
    try {
      runBackgroundChecks();
    } catch (err) {
      console.error('Background check error:', err);
    }
  }, 5 * 60 * 1000);

  const nodeDb = createNodeSqliteClient();
  const nodeStore = createLocalMediaStore();
  const nodeApiApp = createApiApp({
    legacyVerifyPassword: verifyPassword,
    resolveBindings: () => ({
      db: nodeDb,
      store: nodeStore,
      env: readNodeRuntimeEnv(),
    }),
  });

  const app = express();
  app.disable('x-powered-by');

  // Delegate all /api/* traffic to the shared Hono edge/node API router
  app.use('/api', async (req, res, next) => {
    try {
      const host = req.get('host') || '127.0.0.1:3000';
      const url = `${req.protocol}://${host}${req.originalUrl}`;
      const headers = new Headers();
      for (const [key, value] of Object.entries(req.headers)) {
        if (value === undefined) continue;
        if (Array.isArray(value)) {
          for (const v of value) headers.append(key, v);
        } else {
          headers.set(key, value);
        }
      }

      const rawBody = await readIncomingBody(req);
      const bodyInit =
        rawBody && rawBody.byteLength > 0
          ? rawBody.buffer.slice(rawBody.byteOffset, rawBody.byteOffset + rawBody.byteLength)
          : undefined;
      const webRequest = new Request(url, {
        method: req.method,
        headers,
        body: bodyInit as ArrayBuffer | undefined,
      });

      const webResponse = await nodeApiApp.fetch(webRequest);
      res.status(webResponse.status);
      webResponse.headers.forEach((value, key) => {
        res.setHeader(key, value);
      });
      const responseBuf = Buffer.from(await webResponse.arrayBuffer());
      res.send(responseBuf);
    } catch (err) {
      next(err);
    }
  });

  const httpServer = http.createServer(app);

  // Vite middleware in dev, static dist in prod
  if (process.env.NODE_ENV !== 'production') {
    const hmrEnabled = process.env.ENABLE_HMR === 'true' && process.env.DISABLE_HMR !== 'true';
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        allowedHosts: true,
        hmr: hmrEnabled ? { server: httpServer } : false,
        ws: hmrEnabled ? { server: httpServer } : false,
        watch: hmrEnabled ? {} : null,
      },
      appType: 'spa',
    });
    if (!hmrEnabled) {
      app.get('/@vite/client', async (_req, res, next) => {
        try {
          const transformed = await vite.transformRequest('/@vite/client');
          if (!transformed) return next();
          const code = transformed.code.replace(
            /const transport = normalizeModuleRunnerTransport\(\(\(\) => \{[\s\S]*?\}\)\(\)\);/,
            'const transport = normalizeModuleRunnerTransport({ connect() {}, disconnect() {}, send() {} });'
          );
          res.setHeader('Content-Type', 'application/javascript');
          res.setHeader('Cache-Control', 'no-cache');
          return res.send(code);
        } catch (err) {
          return next(err);
        }
      });
    }
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const PORT = 3000;
  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`SunMedX CMMS server listening on http://localhost:${PORT}`);
  });
}

startServer();
