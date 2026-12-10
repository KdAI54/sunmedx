import type { Context, Next } from 'hono';
import type { UserRole } from '../types/cmms.ts';
import { resolveEffectiveSessionSecret, verifySessionTokenPortable } from './crypto.ts';
import type { ApiContextVars } from './types.ts';

export type ApiContext = Context<{ Variables: ApiContextVars }>;

const rateLimitBuckets = new Map<string, { count: number; resetAt: number }>();

export function createRateLimiter(bucketPrefix: string, maxRequests: number, windowMs: number) {
  return async (c: ApiContext, next: Next) => {
    const clientIp =
      c.req.header('cf-connecting-ip') ||
      c.req.header('x-forwarded-for')?.split(',')[0]?.trim() ||
      'unknown';
    const key = `${bucketPrefix}:${clientIp}`;
    const now = Date.now();
    const entry = rateLimitBuckets.get(key);
    if (!entry || now > entry.resetAt) {
      rateLimitBuckets.set(key, { count: 1, resetAt: now + windowMs });
      await next();
      return;
    }
    entry.count += 1;
    if (entry.count > maxRequests) {
      const retryAfterSec = Math.max(1, Math.ceil((entry.resetAt - now) / 1000));
      c.header('Retry-After', String(retryAfterSec));
      return c.json({ error: 'Too many requests. Please wait a few minutes and try again.' }, 429);
    }
    await next();
  };
}

export async function requireAuthMiddleware(c: ApiContext, next: Next) {
  const authHeader = c.req.header('authorization');
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return c.json({ error: 'Authentication required' }, 401);
  }
  const token = authHeader.slice('Bearer '.length).trim();
  const db = c.get('db');
  const sessionSecret = await resolveEffectiveSessionSecret(db, c.get('env').SESSION_SECRET);
  const payload = await verifySessionTokenPortable(token, sessionSecret);
  if (!payload) {
    return c.json({ error: 'Invalid or expired session token' }, 401);
  }
  const row = await db.get<{
    id: string;
    email: string;
    name: string;
    role: UserRole;
    department_id: string | null;
    vendor_id: string | null;
    active: number;
    is_demo?: number;
  }>(
    `SELECT id, email, name, role, department_id, vendor_id, active, is_demo FROM users WHERE id = ?`,
    [payload.sub]
  );

  if (!row || row.active !== 1) {
    return c.json({ error: 'User account inactive or not found' }, 401);
  }

  c.set('user', {
    id: row.id,
    email: row.email,
    name: row.name,
    role: row.role,
    departmentId: row.department_id,
    vendorId: row.vendor_id,
    isDemo: Boolean(row.is_demo),
  });
  await next();
}

export function requireRoleMiddleware(...allowedRoles: UserRole[]) {
  return async (c: ApiContext, next: Next) => {
    const user = c.get('user');
    if (!user) {
      return c.json({ error: 'Authentication required' }, 401);
    }
    if (!allowedRoles.includes(user.role)) {
      return c.json(
        { error: `Access restricted: requires one of [${allowedRoles.join(', ')}]` },
        403
      );
    }
    await next();
  };
}
