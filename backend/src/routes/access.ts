import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { Context, Next } from 'hono';
import { Hono } from 'hono';
import { DATA_DIR, ensureDataDirs } from '../store.js';
import { detectLanIp } from '../system.js';

export type UserRole = 'admin' | 'operator' | 'viewer';

export interface StoredUser {
  id: string;
  username: string;
  role: UserRole;
  salt: string;
  hash: string;
  createdAt: string;
}

interface AuthConfig {
  enabled: boolean;
  allowLanAccess?: boolean;
  secret: string;
  users: StoredUser[];
}

export function isMobileEnvironment(): boolean {
  if (
    process.env.MCSOA_MOBILE === '1' ||
    process.env.MCSOA_MOBILE === 'true' ||
    Boolean(process.env.MCSOA_IOS_JVM_BRIDGE)
  ) {
    return true;
  }
  if (process.cwd().includes('com.mcsoa.app')) return true;
  if (fs.existsSync('/system/build.prop')) return true;
  return false;
}

const AUTH_FILE = path.join(DATA_DIR, 'auth.json');

function loadAuth(): AuthConfig {
  ensureDataDirs();
  const defaultLan = !isMobileEnvironment();
  if (!fs.existsSync(AUTH_FILE)) {
    const fresh: AuthConfig = {
      enabled: false,
      allowLanAccess: defaultLan,
      secret: crypto.randomBytes(32).toString('hex'),
      users: [],
    };
    fs.writeFileSync(AUTH_FILE, JSON.stringify(fresh, null, 2), 'utf-8');
    return fresh;
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(AUTH_FILE, 'utf-8')) as AuthConfig;
    if (typeof parsed.allowLanAccess !== 'boolean') {
      parsed.allowLanAccess = defaultLan;
    }
    return parsed;
  } catch {
    return {
      enabled: false,
      allowLanAccess: defaultLan,
      secret: crypto.randomBytes(32).toString('hex'),
      users: [],
    };
  }
}

let authConfig = loadAuth();

export function isLanAccessAllowed(): boolean {
  return authConfig.allowLanAccess ?? !isMobileEnvironment();
}

export function isLoopbackIp(rawIp: string | null | undefined): boolean {
  if (!rawIp) return true;
  const ip = rawIp.trim();
  return ip === '127.0.0.1' || ip === '::1' || ip === '::ffff:127.0.0.1' || ip === 'localhost';
}

function saveAuth(): void {
  ensureDataDirs();
  fs.writeFileSync(AUTH_FILE, JSON.stringify(authConfig, null, 2), 'utf-8');
}

function hashPassword(password: string, salt: string): string {
  return crypto.scryptSync(password, salt, 64).toString('hex');
}

function signToken(user: StoredUser): string {
  const payload = Buffer.from(
    JSON.stringify({
      sub: user.id,
      username: user.username,
      role: user.role,
      exp: Date.now() + 7 * 24 * 3600 * 1000,
    })
  ).toString('base64url');
  const sig = crypto
    .createHmac('sha256', authConfig.secret)
    .update(payload)
    .digest('base64url');
  return `${payload}.${sig}`;
}

export function verifyToken(token: string): { sub: string; username: string; role: UserRole } | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payload, sig] = parts;
  const expected = crypto
    .createHmac('sha256', authConfig.secret)
    .update(payload)
    .digest('base64url');
  if (sig !== expected) return null;
  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf-8')) as {
      sub: string;
      username: string;
      role: UserRole;
      exp: number;
    };
    if (Date.now() > parsed.exp) return null;
    return { sub: parsed.sub, username: parsed.username, role: parsed.role };
  } catch {
    return null;
  }
}

function extractToken(c: Context): string | null {
  const authHeader = c.req.header('Authorization');
  if (authHeader?.startsWith('Bearer ')) {
    return authHeader.slice(7).trim();
  }
  const cookie = c.req.header('Cookie') ?? '';
  const match = cookie.match(/(?:^|;\s*)mc_token=([^;]+)/);
  return match ? decodeURIComponent(match[1]) : null;
}

export async function authMiddleware(c: Context, next: Next) {
  if (!authConfig.enabled || authConfig.users.length === 0) {
    return next();
  }
  const reqPath = c.req.path;
  if (
    reqPath === '/api/health' ||
    reqPath === '/api/auth/status' ||
    reqPath === '/api/auth/login' ||
    reqPath === '/api/auth/logout'
  ) {
    return next();
  }
  const token = extractToken(c);
  const session = token ? verifyToken(token) : null;
  if (!session) {
    return c.json({ error: 'Authentication required', authRequired: true }, 401);
  }
  // Viewer role is read-only
  if (session.role === 'viewer' && c.req.method !== 'GET') {
    return c.json({ error: 'Viewer role is read-only' }, 403);
  }
  return next();
}

export const accessRoutes = new Hono();

accessRoutes.get('/status', (c) => {
  const token = extractToken(c);
  const user = token ? verifyToken(token) : null;
  return c.json({
    enabled: authConfig.enabled,
    hasUsers: authConfig.users.length > 0,
    authenticated: !authConfig.enabled || Boolean(user),
    user,
  });
});

accessRoutes.post('/login', async (c) => {
  const body = (await c.req.json()) as { username?: string; password?: string };
  const username = body.username?.trim().toLowerCase();
  const password = body.password ?? '';
  const user = authConfig.users.find((u) => u.username.toLowerCase() === username);
  if (!user || hashPassword(password, user.salt) !== user.hash) {
    return c.json({ error: 'Invalid username or password' }, 401);
  }
  const token = signToken(user);
  c.header(
    'Set-Cookie',
    `mc_token=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${7 * 24 * 3600}`
  );
  return c.json({
    ok: true,
    token,
    user: { sub: user.id, username: user.username, role: user.role },
  });
});

accessRoutes.post('/logout', (c) => {
  c.header('Set-Cookie', 'mc_token=; Path=/; HttpOnly; Max-Age=0');
  return c.json({ ok: true });
});

accessRoutes.get('/users', (c) => {
  return c.json({
    enabled: authConfig.enabled,
    allowLanAccess: isLanAccessAllowed(),
    isMobile: isMobileEnvironment(),
    lanIp: detectLanIp(),
    users: authConfig.users.map((u) => ({
      id: u.id,
      username: u.username,
      role: u.role,
      createdAt: u.createdAt,
    })),
  });
});

accessRoutes.patch('/lan', async (c) => {
  const body = (await c.req.json()) as { allowLanAccess?: boolean };
  const enableLan = Boolean(body.allowLanAccess);
  if (enableLan && authConfig.users.length === 0) {
    return c.json(
      {
        error:
          'Create a dashboard user with a password below before enabling LAN access.',
      },
      400
    );
  }
  authConfig.allowLanAccess = enableLan;
  if (enableLan) {
    // Require login automatically whenever LAN dashboard access is enabled
    authConfig.enabled = true;
  }
  saveAuth();
  return c.json({
    allowLanAccess: authConfig.allowLanAccess,
    enabled: authConfig.enabled,
  });
});

accessRoutes.post('/users', async (c) => {
  const body = (await c.req.json()) as {
    username?: string;
    password?: string;
    role?: UserRole;
  };
  const username = body.username?.trim();
  const password = body.password ?? '';
  const role: UserRole = body.role && ['admin', 'operator', 'viewer'].includes(body.role)
    ? body.role
    : 'operator';

  if (!username || password.length < 4) {
    return c.json({ error: 'Username and password (min 4 chars) are required' }, 400);
  }
  if (authConfig.users.some((u) => u.username.toLowerCase() === username.toLowerCase())) {
    return c.json({ error: 'User already exists' }, 409);
  }

  const salt = crypto.randomBytes(16).toString('hex');
  const user: StoredUser = {
    id: crypto.randomUUID(),
    username,
    role,
    salt,
    hash: hashPassword(password, salt),
    createdAt: new Date().toISOString(),
  };
  authConfig.users.push(user);
  saveAuth();

  return c.json({
    user: { id: user.id, username: user.username, role: user.role, createdAt: user.createdAt },
  });
});

accessRoutes.delete('/users/:id', (c) => {
  const id = c.req.param('id');
  const before = authConfig.users.length;
  authConfig.users = authConfig.users.filter((u) => u.id !== id);
  if (authConfig.users.length === 0) {
    authConfig.enabled = false;
    authConfig.allowLanAccess = false;
  }
  saveAuth();
  return c.json({
    ok: authConfig.users.length < before,
    enabled: authConfig.enabled,
    allowLanAccess: authConfig.allowLanAccess,
  });
});

accessRoutes.patch('/toggle', async (c) => {
  const body = (await c.req.json()) as { enabled?: boolean };
  if (body.enabled && authConfig.users.length === 0) {
    return c.json({ error: 'Create at least one Admin user before enabling authentication' }, 400);
  }
  if (!body.enabled && isLanAccessAllowed()) {
    return c.json(
      {
        error:
          'Disable LAN Dashboard Access first — a password is required while LAN access is enabled.',
      },
      400
    );
  }
  authConfig.enabled = Boolean(body.enabled);
  saveAuth();
  return c.json({ enabled: authConfig.enabled });
});
