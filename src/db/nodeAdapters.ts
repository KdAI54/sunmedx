import fs from 'node:fs';
import path from 'node:path';
import type { SQLInputValue } from 'node:sqlite';
import type { DbClient, ObjectStore, StorageObject } from '../api/types.ts';
import { db } from './database.ts';

const MEDIA_DIR = path.resolve(process.cwd(), 'data', 'media');
if (!fs.existsSync(MEDIA_DIR)) {
  fs.mkdirSync(MEDIA_DIR, { recursive: true });
}

function resolveSafeMediaPath(key: string): string | null {
  const cleanKey = key.replace(/^\/+/, '');
  const resolved = path.resolve(MEDIA_DIR, cleanKey);
  if (!resolved.startsWith(MEDIA_DIR + path.sep)) {
    return null;
  }
  return resolved;
}

function inferContentTypeFromKey(key: string): string {
  const ext = path.extname(key).toLowerCase();
  if (ext === '.png') return 'image/png';
  if (ext === '.jpg' || ext === '.jpeg') return 'image/jpeg';
  if (ext === '.webp') return 'image/webp';
  if (ext === '.svg') return 'image/svg+xml';
  if (ext === '.pdf') return 'application/pdf';
  if (ext === '.json') return 'application/json';
  return 'application/octet-stream';
}

export function createNodeSqliteClient(): DbClient {
  return {
    async all<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T[]> {
      const stmt = db.prepare(sql);
      return stmt.all(...(params as SQLInputValue[])) as T[];
    },
    async get<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T | undefined> {
      const stmt = db.prepare(sql);
      return stmt.get(...(params as SQLInputValue[])) as T | undefined;
    },
    async run(sql: string, params: unknown[] = []) {
      const stmt = db.prepare(sql);
      const info = stmt.run(...(params as SQLInputValue[]));
      return { changes: Number(info.changes ?? 0) };
    },
    async batch(statements: Array<{ sql: string; params?: unknown[] }>) {
      if (statements.length === 0) return;
      db.exec('BEGIN');
      try {
        for (const s of statements) {
          db.prepare(s.sql).run(...((s.params ?? []) as SQLInputValue[]));
        }
        db.exec('COMMIT');
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }
    },
  };
}

export function createLocalMediaStore(): ObjectStore {
  return {
    isConfigured: true,
    async put(key: string, data: Uint8Array | string, contentType: string) {
      const filePath = resolveSafeMediaPath(key);
      if (!filePath) {
        throw new Error('Invalid storage object key.');
      }
      await fs.promises.mkdir(path.dirname(filePath), { recursive: true });
      const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : data;
      await fs.promises.writeFile(filePath, bytes);
      await fs.promises.writeFile(`${filePath}.meta.json`, JSON.stringify({ contentType }), 'utf8');
    },
    async get(key: string): Promise<StorageObject | null> {
      const filePath = resolveSafeMediaPath(key);
      if (!filePath || !fs.existsSync(filePath)) {
        return null;
      }
      const data = await fs.promises.readFile(filePath);
      let contentType = inferContentTypeFromKey(key);
      const metaPath = `${filePath}.meta.json`;
      if (fs.existsSync(metaPath)) {
        try {
          const parsed = JSON.parse(await fs.promises.readFile(metaPath, 'utf8')) as {
            contentType?: string;
          };
          if (parsed.contentType) contentType = parsed.contentType;
        } catch {
          // Ignore corrupted meta sidecar and keep inferred MIME type
        }
      }
      return {
        data: new Uint8Array(data),
        contentType,
      };
    },
  };
}
