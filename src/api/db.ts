import type { D1Database, DbClient, ObjectStore, R2Bucket } from './types.ts';

export function createD1Client(d1: D1Database): DbClient {
  return {
    async all<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T[]> {
      const stmt = params.length > 0 ? d1.prepare(sql).bind(...params) : d1.prepare(sql);
      const res = await stmt.all<T>();
      return res.results ?? [];
    },
    async get<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T | undefined> {
      const stmt = params.length > 0 ? d1.prepare(sql).bind(...params) : d1.prepare(sql);
      const row = await stmt.first<T>();
      return row ?? undefined;
    },
    async run(sql: string, params: unknown[] = []) {
      const stmt = params.length > 0 ? d1.prepare(sql).bind(...params) : d1.prepare(sql);
      const res = await stmt.run();
      return { changes: Number(res.meta?.changes ?? 0) };
    },
    async batch(statements: Array<{ sql: string; params?: unknown[] }>) {
      if (statements.length === 0) return;
      const prepared = statements.map((s) =>
        s.params && s.params.length > 0 ? d1.prepare(s.sql).bind(...s.params) : d1.prepare(s.sql)
      );
      await d1.batch(prepared);
    },
  };
}

export function createR2ObjectStore(bucket?: R2Bucket): ObjectStore {
  if (!bucket) {
    return {
      isConfigured: false,
      async put() {
        throw new Error('R2 bucket binding BUCKET is not configured.');
      },
      async get() {
        return null;
      },
    };
  }
  return {
    isConfigured: true,
    async put(key: string, data: Uint8Array | string, contentType: string) {
      await bucket.put(key, data, {
        httpMetadata: {
          contentType,
          cacheControl: 'public, max-age=31536000, immutable',
        },
      });
    },
    async get(key: string) {
      const obj = await bucket.get(key);
      if (!obj) return null;
      const buf = await obj.arrayBuffer();
      return {
        data: new Uint8Array(buf),
        contentType: obj.httpMetadata?.contentType || 'application/octet-stream',
      };
    },
  };
}
