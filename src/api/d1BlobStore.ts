import type { DbClient, ObjectStore, RuntimeEnv, StorageObject } from './types.ts';

const encoder = new TextEncoder();

export function createD1BlobObjectStore(db: DbClient): ObjectStore {
  return {
    isConfigured: true,
    async put(key: string, data: Uint8Array | string, contentType: string) {
      const bytes = typeof data === 'string' ? encoder.encode(data) : data;
      // Store raw bytes in D1 table `app_blobs`
      await db.run(
        `INSERT INTO app_blobs (key, content_type, data_base64, updated_at)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET content_type = excluded.content_type, data_base64 = excluded.data_base64, updated_at = excluded.updated_at`,
        [key, contentType, btoa(String.fromCharCode(...bytes)), new Date().toISOString()]
      );
    },
    async get(key: string): Promise<StorageObject | null> {
      const row = await db.get<{ content_type: string; data_base64: string }>(
        `SELECT content_type, data_base64 FROM app_blobs WHERE key = ?`,
        [key]
      );
      if (!row) return null;
      const bin = atob(row.data_base64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) {
        bytes[i] = bin.charCodeAt(i);
      }
      return {
        data: bytes,
        contentType: row.content_type || 'application/octet-stream',
      };
    },
  };
}
