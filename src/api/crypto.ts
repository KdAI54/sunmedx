import type { UserRole } from '../types/cmms.ts';
import type { DbClient } from './types.ts';

const encoder = new TextEncoder();
const decoder = new TextDecoder();

let cachedEphemeralSecret = '';
const dbSessionSecretCache = new WeakMap<DbClient, string>();
const dbSessionSecretInFlight = new WeakMap<DbClient, Promise<string>>();

export function getEffectiveSessionSecret(configuredSecret?: string): string {
  const trimmed = configuredSecret?.trim();
  if (trimmed) return trimmed;
  if (!cachedEphemeralSecret) {
    const bytes = new Uint8Array(32);
    crypto.getRandomValues(bytes);
    cachedEphemeralSecret = toHex(bytes);
  }
  return cachedEphemeralSecret;
}

export async function resolveEffectiveSessionSecret(
  db: DbClient,
  configuredSecret?: string
): Promise<string> {
  const trimmed = configuredSecret?.trim();
  if (trimmed) return trimmed;

  const cached = dbSessionSecretCache.get(db);
  if (cached) return cached;

  const pending = dbSessionSecretInFlight.get(db);
  if (pending) return pending;

  const loadPromise = (async () => {
    try {
      const existing = await db
        .get<{ value: string }>(`SELECT value FROM app_config WHERE key = 'session_secret'`)
        .catch(() => undefined);
      if (existing?.value && existing.value.trim().length >= 16) {
        const val = existing.value.trim();
        dbSessionSecretCache.set(db, val);
        return val;
      }

      const candidate = randomHex(32);
      await db
        .run(`INSERT OR IGNORE INTO app_config (key, value) VALUES ('session_secret', ?)`, [candidate])
        .catch(() => undefined);

      const confirmed = await db
        .get<{ value: string }>(`SELECT value FROM app_config WHERE key = 'session_secret'`)
        .catch(() => undefined);
      const resolved = confirmed?.value?.trim() || candidate;
      dbSessionSecretCache.set(db, resolved);
      return resolved;
    } catch {
      return getEffectiveSessionSecret(configuredSecret);
    } finally {
      dbSessionSecretInFlight.delete(db);
    }
  })();

  dbSessionSecretInFlight.set(db, loadPromise);
  return loadPromise;
}

export function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function fromHex(hex: string): Uint8Array<ArrayBuffer> {
  const clean = hex.trim();
  const out = new Uint8Array(new ArrayBuffer(clean.length / 2));
  for (let i = 0; i < out.length; i += 1) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function toBase64Url(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 1) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function fromBase64Url(b64url: string): Uint8Array {
  const b64 = b64url.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((b64url.length + 3) % 4);
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) {
    bytes[i] = bin.charCodeAt(i);
  }
  return bytes;
}

export function timingSafeEqualBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

export function randomId(prefix: string, len = 8): string {
  return `${prefix}-${crypto.randomUUID().replace(/-/g, '').slice(0, len)}`;
}

export function randomHex(byteLength: number): string {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  return toHex(bytes);
}

export function randomIntRange(maxExclusive: number): number {
  const arr = new Uint32Array(1);
  const limit = Math.floor(0x100000000 / maxExclusive) * maxExclusive;
  let val = 0;
  do {
    crypto.getRandomValues(arr);
    val = arr[0];
  } while (val >= limit);
  return val % maxExclusive;
}

export function generateDemoPassword(): string {
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const lower = 'abcdefghijkmnpqrstuvwxyz';
  const digits = '23456789';
  const symbols = '!@#$%';
  const allChars = upper + lower + digits + symbols;
  const pick = (pool: string) => pool[randomIntRange(pool.length)];
  const raw = [pick(upper), pick(lower), pick(digits), pick(symbols)];
  for (let i = 0; i < 8; i += 1) raw.push(pick(allChars));
  for (let i = raw.length - 1; i > 0; i -= 1) {
    const j = randomIntRange(i + 1);
    [raw[i], raw[j]] = [raw[j], raw[i]];
  }
  return raw.join('');
}

export async function hashPasswordPortable(password: string): Promise<string> {
  const salt = new Uint8Array(16);
  crypto.getRandomValues(salt);
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    encoder.encode(password),
    { name: 'PBKDF2' },
    false,
    ['deriveBits']
  );
  const bits = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt,
      iterations: 100_000,
      hash: 'SHA-256',
    },
    keyMaterial,
    256
  );
  return `pbkdf2$100000$${toHex(salt)}$${toHex(new Uint8Array(bits))}`;
}

export async function verifyPasswordPortable(
  password: string,
  storedHash: string,
  legacyVerify?: (pwd: string, hash: string) => boolean | Promise<boolean>
): Promise<boolean> {
  try {
    if (!storedHash) return false;
    if (storedHash.startsWith('pbkdf2$')) {
      const parts = storedHash.split('$');
      if (parts.length !== 4) return false;
      const iterations = Number(parts[1]);
      const saltHex = parts[2];
      const expectedHex = parts[3];
      if (!Number.isFinite(iterations) || iterations < 1000 || !saltHex || !expectedHex) {
        return false;
      }
      const keyMaterial = await crypto.subtle.importKey(
        'raw',
        encoder.encode(password),
        { name: 'PBKDF2' },
        false,
        ['deriveBits']
      );
      const bits = await crypto.subtle.deriveBits(
        {
          name: 'PBKDF2',
          salt: fromHex(saltHex),
          iterations,
          hash: 'SHA-256',
        },
        keyMaterial,
        256
      );
      return timingSafeEqualBytes(new Uint8Array(bits), fromHex(expectedHex));
    }
    if (legacyVerify) {
      return await legacyVerify(password, storedHash);
    }
    return false;
  } catch {
    return false;
  }
}

async function importHmacKey(secret: string): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify']
  );
}

export interface SessionTokenPayload {
  sub: string;
  role: UserRole;
  exp: number;
}

const TOKEN_TTL_MS = 24 * 60 * 60 * 1000;

export async function signSessionTokenPortable(
  userId: string,
  role: UserRole,
  configuredSecret?: string
): Promise<string> {
  const payload: SessionTokenPayload = {
    sub: userId,
    role,
    exp: Date.now() + TOKEN_TTL_MS,
  };
  const encoded = toBase64Url(encoder.encode(JSON.stringify(payload)));
  const key = await importHmacKey(getEffectiveSessionSecret(configuredSecret));
  const sigBuf = await crypto.subtle.sign('HMAC', key, encoder.encode(encoded));
  return `${encoded}.${toBase64Url(new Uint8Array(sigBuf))}`;
}

export async function verifySessionTokenPortable(
  token: string,
  configuredSecret?: string
): Promise<SessionTokenPayload | null> {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  if (!encoded || !sig) return null;

  try {
    const key = await importHmacKey(getEffectiveSessionSecret(configuredSecret));
    const expectedSig = new Uint8Array(
      await crypto.subtle.sign('HMAC', key, encoder.encode(encoded))
    );
    const actualSig = fromBase64Url(sig);
    if (!timingSafeEqualBytes(actualSig, expectedSig)) return null;

    const parsed = JSON.parse(decoder.decode(fromBase64Url(encoded))) as SessionTokenPayload;
    if (!parsed.sub || !parsed.exp || parsed.exp < Date.now()) return null;
    return parsed;
  } catch {
    return null;
  }
}

export async function verifyRazorpaySignaturePortable(
  rawBody: string,
  signatureHeader: string,
  secret?: string
): Promise<boolean> {
  const cleanSecret = secret?.trim();
  if (!cleanSecret || !signatureHeader) return false;
  const key = await importHmacKey(cleanSecret);
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, encoder.encode(rawBody)));
  const expectedHex = toHex(sig);
  return timingSafeEqualBytes(
    encoder.encode(signatureHeader.trim().toLowerCase()),
    encoder.encode(expectedHex.toLowerCase())
  );
}

export async function verifyStripeSignaturePortable(
  rawBody: string,
  sigHeader: string,
  secret?: string
): Promise<boolean> {
  const cleanSecret = secret?.trim();
  if (!cleanSecret || !sigHeader) return false;
  const parts = sigHeader.split(',').reduce<Record<string, string>>((acc, part) => {
    const [k, v] = part.split('=');
    if (k && v) acc[k.trim()] = v.trim();
    return acc;
  }, {});
  const timestamp = parts.t;
  const signature = parts.v1;
  if (!timestamp || !signature) return false;
  const key = await importHmacKey(cleanSecret);
  const sig = new Uint8Array(
    await crypto.subtle.sign('HMAC', key, encoder.encode(`${timestamp}.${rawBody}`))
  );
  const expectedHex = toHex(sig);
  return timingSafeEqualBytes(
    encoder.encode(signature.toLowerCase()),
    encoder.encode(expectedHex.toLowerCase())
  );
}
