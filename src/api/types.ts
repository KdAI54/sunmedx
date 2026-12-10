import type { AuthUser } from '../types/cmms.ts';

export interface D1PreparedStatement {
  bind(...values: unknown[]): D1PreparedStatement;
  first<T = Record<string, unknown>>(colName?: string): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<{ results?: T[]; success: boolean; meta?: Record<string, unknown> }>;
  run(): Promise<{ success: boolean; meta?: { changes?: number; last_row_id?: number } }>;
}

export interface D1Database {
  prepare(query: string): D1PreparedStatement;
  batch<T = unknown>(statements: D1PreparedStatement[]): Promise<Array<{ results?: T[]; success: boolean }>>;
  exec(query: string): Promise<{ count: number; duration: number }>;
}

export interface R2ObjectBody {
  body: ReadableStream<Uint8Array> | null;
  arrayBuffer(): Promise<ArrayBuffer>;
  text(): Promise<string>;
  httpMetadata?: {
    contentType?: string;
    cacheControl?: string;
  };
  etag?: string;
}

export interface R2Bucket {
  get(key: string): Promise<R2ObjectBody | null>;
  put(
    key: string,
    value: ArrayBuffer | ArrayBufferView | ReadableStream<Uint8Array> | string,
    options?: { httpMetadata?: { contentType?: string; cacheControl?: string } }
  ): Promise<unknown>;
  delete(keys: string | string[]): Promise<void>;
}

export interface DbRunResult {
  changes: number;
}

export interface DbClient {
  all<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T[]>;
  get<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T | undefined>;
  run(sql: string, params?: unknown[]): Promise<DbRunResult>;
  batch(statements: Array<{ sql: string; params?: unknown[] }>): Promise<void>;
}

export interface StorageObject {
  data: Uint8Array;
  contentType: string;
}

export interface ObjectStore {
  isConfigured: boolean;
  put(key: string, data: Uint8Array | string, contentType: string): Promise<void>;
  get(key: string): Promise<StorageObject | null>;
}

export interface RuntimeEnv {
  DB?: D1Database;
  BUCKET?: R2Bucket;
  RUNTIME_KIND?: 'cloudflare' | 'node';
  APP_URL?: string;
  CORS_ALLOWED_ORIGINS?: string;
  SESSION_SECRET?: string;
  SUNMEDX_ADMIN_PASSCODE?: string;
  BREVO_API_KEY?: string;
  RESEND_API_KEY?: string;
  LEAD_ALERT_TO_EMAIL?: string;
  LEAD_ALERT_TO_EMAI?: string;
  LEAD_ALERT_FROM_EMAIL?: string;
  RAZORPAY_KEY_ID?: string;
  RAZORPAY_KEY_SECRET?: string;
  RAZORPAY_WEBHOOK_SECRET?: string;
  STRIPE_PUBLISHABLE_KEY?: string;
  STRIPE_SECRET_KEY?: string;
  STRIPE_WEBHOOK_SECRET?: string;
}

export interface ApiContextVars {
  db: DbClient;
  store: ObjectStore;
  env: RuntimeEnv;
  user?: AuthUser;
}
