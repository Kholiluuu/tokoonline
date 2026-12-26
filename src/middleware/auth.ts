import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { stores, users } from '../db/schema.ts';

export interface AppAuthUser {
  id: number;
  uid: string;
  username: string | null;
  name: string;
  email: string;
  avatarUrl: string | null;
  role: 'super_admin' | 'store_owner';
  isActive: boolean;
  storeId: number | null;
  isEnvAdmin?: boolean;
}

export interface AuthRequest extends Request {
  user?: AppAuthUser;
}

interface SessionPayload {
  userId: number;
  role: 'super_admin' | 'store_owner';
  isEnvAdmin?: boolean;
  exp: number;
}

// Keep signing secret in process.env or generate an ephemeral in-memory secret on boot.
const SESSION_KEY =
  (process.env['SESSION_SECRET'] ?? '').trim() || crypto.randomBytes(32).toString('hex');

const SESSION_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours

export function hashPassword(plain: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(plain, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(plain: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  if (!salt || !keyHex) return false;
  try {
    const derived = crypto.scryptSync(plain, salt, 64);
    const keyBuf = Buffer.from(keyHex, 'hex');
    if (derived.length !== keyBuf.length) return false;
    return crypto.timingSafeEqual(derived, keyBuf);
  } catch {
    return false;
  }
}

export function constantTimeEqual(a: string, b: string): boolean {
  const hashA = crypto.createHash('sha256').update(a).digest();
  const hashB = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

export function createSessionToken(params: {
  userId: number;
  role: 'super_admin' | 'store_owner';
  isEnvAdmin?: boolean;
}): string {
  const payload: SessionPayload = {
    userId: params.userId,
    role: params.role,
    isEnvAdmin: Boolean(params.isEnvAdmin),
    exp: Date.now() + SESSION_TTL_MS,
  };
  const body = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_KEY).update(body).digest('base64url');
  return `${body}.${sig}`;
}

export function verifySessionToken(token: string): SessionPayload | null {
  const dot = token.indexOf('.');
  if (dot <= 0) return null;
  const body = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  if (!body || !sig) return null;

  const expectedSig = crypto.createHmac('sha256', SESSION_KEY).update(body).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }

  try {
    const parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as SessionPayload;
    if (!parsed || typeof parsed.exp !== 'number' || Date.now() > parsed.exp) {
      return null;
    }
    if (typeof parsed.userId !== 'number') return null;
    return parsed;
  } catch {
    return null;
  }
}

export function getEnvAdminConfig(): { username: string; password: string } | null {
  const password = (process.env['ADMIN_PASSWORD'] ?? '').trim();
  if (!password) return null;
  const username = (process.env['ADMIN_USERNAME'] ?? 'admin').trim().toLowerCase() || 'admin';
  return { username, password };
}

export async function loadAppUserById(userId: number): Promise<AppAuthUser | null> {
  const rows = await db.select().from(users).where(eq(users.id, userId)).limit(1);
  const u = rows[0];
  if (!u) return null;

  const ownedStore = await db
    .select({ id: stores.id })
    .from(stores)
    .where(eq(stores.ownerId, u.id))
    .limit(1);

  return {
    id: u.id,
    uid: u.uid,
    username: u.username,
    name: u.name,
    email: u.email,
    avatarUrl: u.avatarUrl,
    role: u.role === 'super_admin' ? 'super_admin' : 'store_owner',
    isActive: u.isActive,
    storeId: ownedStore[0]?.id ?? null,
  };
}

export async function requireAuth(
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required. Please sign in.' });
    return;
  }

  const token = authHeader.slice('Bearer '.length).trim();
  const payload = verifySessionToken(token);
  if (!payload) {
    res.status(401).json({ error: 'Session expired or invalid. Please sign in again.' });
    return;
  }

  try {
    if (payload.isEnvAdmin) {
      const envAdmin = getEnvAdminConfig();
      if (!envAdmin) {
        res.status(401).json({ error: 'Admin session is no longer valid.' });
        return;
      }
      const firstStore = await db
        .select({ id: stores.id })
        .from(stores)
        .orderBy(stores.id)
        .limit(1);

      req.user = {
        id: 0,
        uid: 'env-super-admin',
        username: envAdmin.username,
        name: 'Administrator',
        email: `${envAdmin.username}@local`,
        avatarUrl: null,
        role: 'super_admin',
        isActive: true,
        storeId: firstStore[0]?.id ?? null,
        isEnvAdmin: true,
      };
      next();
      return;
    }

    const appUser = await loadAppUserById(payload.userId);
    if (!appUser) {
      res.status(401).json({ error: 'Account no longer exists.' });
      return;
    }
    if (!appUser.isActive) {
      res.status(403).json({ error: 'This account has been deactivated by an administrator.' });
      return;
    }

    req.user = appUser;
    next();
  } catch (error) {
    console.error('Auth verification failed:', error);
    res.status(500).json({ error: 'Unable to verify authentication session.' });
  }
}

export function requireSuperAdmin(
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): void {
  if (!req.user || req.user.role !== 'super_admin') {
    res.status(403).json({ error: 'Super Admin access is required.' });
    return;
  }
  next();
}

export function resolveScopedStoreId(
  user: AppAuthUser,
  requestedStoreId?: number | null,
): number | null {
  if (user.role === 'super_admin') {
    return requestedStoreId && requestedStoreId > 0 ? requestedStoreId : user.storeId;
  }
  return user.storeId;
}
