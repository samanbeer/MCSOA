import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import type { Context, Next } from 'hono';
import { Hono } from 'hono';
import { LoginThrottle } from '../loginThrottle.js';
import {
  PERMISSIONS,
  type Permission,
  parsePermissions,
  requirementFor,
} from '../permissions.js';
import { getRequestContext } from '../requestContext.js';
import { DATA_DIR, ensureDataDirs } from '../store.js';
import { detectLanIp } from '../system.js';

export type UserRole = 'admin' | 'operator' | 'viewer';

export interface StoredUser {
  id: string;
  username: string;
  role: UserRole;
  /** What the admin allowed to an operator. Missing: everything, as before permissions existed. */
  permissions?: Permission[];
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
const SETUP_CODE_FILE = path.join(DATA_DIR, 'setup-code.txt');
const MIN_PASSWORD_LENGTH = 8;

const scrypt = promisify(crypto.scrypt) as (
  password: string,
  salt: string,
  keylen: number
) => Promise<Buffer>;
const throttle = new LoginThrottle();

/** Equal-time comparison, so response timing reveals nothing about the expected value. */
function safeEqual(a: string, b: string): boolean {
  const ha = crypto.createHash('sha256').update(a).digest();
  const hb = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(ha, hb);
}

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
    // Managing users needs an admin. Older versions let any role do it, so an install could
    // have been left without one.
    if (parsed.users.length > 0 && !parsed.users.some((u) => u.role === 'admin')) {
      parsed.users[0].role = 'admin';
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

function saveAuth(): void {
  ensureDataDirs();
  const tmp = `${AUTH_FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(authConfig, null, 2), { encoding: 'utf-8', mode: 0o600 });
  fs.renameSync(tmp, AUTH_FILE);
  if (authConfig.users.length > 0) fs.rmSync(SETUP_CODE_FILE, { force: true });
}

/**
 * Until the first user exists, only this device can use the panel. Another device on the network
 * may create that first user, but only with this code, which is readable on the host alone.
 */
export function ensureSetupCode(): { code: string; file: string } | null {
  if (authConfig.users.length > 0 || !isLanAccessAllowed()) return null;
  ensureDataDirs();
  let code = '';
  try {
    code = fs.readFileSync(SETUP_CODE_FILE, 'utf-8').trim();
  } catch {
    // Not created yet
  }
  if (code.length < 8) {
    code = crypto.randomBytes(5).toString('hex').toUpperCase();
    fs.writeFileSync(SETUP_CODE_FILE, `${code}\n`, { encoding: 'utf-8', mode: 0o600 });
  }
  return { code, file: SETUP_CODE_FILE };
}

async function hashPassword(password: string, salt: string): Promise<string> {
  return (await scrypt(password, salt, 64)).toString('hex');
}

async function createStoredUser(
  username: string,
  password: string,
  role: UserRole
): Promise<StoredUser> {
  const salt = crypto.randomBytes(16).toString('hex');
  return {
    id: crypto.randomUUID(),
    username,
    role,
    salt,
    hash: await hashPassword(password, salt),
    createdAt: new Date().toISOString(),
  };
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

export interface Session {
  sub: string;
  username: string;
  role: UserRole;
  /** Missing for viewers, who may look but not change anything. */
  permissions?: Permission[];
}

function effectivePermissions(user: StoredUser): Permission[] | undefined {
  if (user.role === 'viewer') return undefined;
  return user.role === 'admin' || !user.permissions ? [...PERMISSIONS] : user.permissions;
}

function toSession(user: StoredUser): Session {
  return {
    sub: user.id,
    username: user.username,
    role: user.role,
    permissions: effectivePermissions(user),
  };
}

function describeUser(user: StoredUser) {
  const { id, username, role, createdAt } = user;
  return { id, username, role, createdAt, permissions: effectivePermissions(user) };
}

let onAccessChange = () => {};

/** Called after the rights of somebody changed, so that open panels can adapt. */
export function setAccessChangeListener(listener: () => void): void {
  onAccessChange = listener;
}

export function verifyToken(token: string): Session | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payload, sig] = parts;
  const expected = crypto
    .createHmac('sha256', authConfig.secret)
    .update(payload)
    .digest('base64url');
  if (!safeEqual(sig, expected)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf-8')) as {
      sub: string;
      username: string;
      role: UserRole;
      exp: number;
    };
    if (Date.now() > parsed.exp) return null;
    // The stored user decides, so deleting a user or changing a role applies at once
    const user = authConfig.users.find((u) => u.id === parsed.sub);
    return user ? toSession(user) : null;
  } catch {
    return null;
  }
}

type HeaderGetter = (name: string) => string | null | undefined;

export function extractToken(header: HeaderGetter): string | null {
  const authHeader = header('authorization');
  if (authHeader?.startsWith('Bearer ')) {
    return authHeader.slice(7).trim();
  }
  const match = (header('cookie') ?? '').match(/(?:^|;\s*)mc_token=([^;]+)/);
  if (!match) return null;
  try {
    return decodeURIComponent(match[1]);
  } catch {
    return null;
  }
}

/** The one rule for who must sign in, shared by the REST API and the WebSocket. */
export function isLoginRequired(isLocal: boolean): boolean {
  return !isLocal || (authConfig.enabled && authConfig.users.length > 0);
}

const FULL_ACCESS: Access = { role: 'admin', permissions: [...PERMISSIONS] };

export type Access = Pick<Session, 'role' | 'permissions'>;

/** What a caller may do right now, or null when it has to sign in first. */
export function resolveAccess(isLocal: boolean, token: string | null): Access | null {
  if (!isLoginRequired(isLocal)) return FULL_ACCESS;
  return token ? verifyToken(token) : null;
}

export function resolveRole(isLocal: boolean, token: string | null): UserRole | null {
  return resolveAccess(isLocal, token)?.role ?? null;
}

const PUBLIC_PATHS = new Set([
  '/api/health',
  '/api/auth/status',
  '/api/auth/login',
  '/api/auth/logout',
  '/api/auth/setup',
  // Protected by the code of the transfer
  '/api/transfer/peer/open',
  '/api/transfer/peer/files',
  '/api/transfer/peer/done',
]);

/**
 * What a viewer may read. Files, backups and world downloads are missing on purpose: they contain
 * passwords and keys of plugins, the RCON password and the like.
 */
const VIEWER_PATHS =
  /^\/api\/(?:system(?:\/(?:telemetry|telemetry-settings|storage))?|software(?:\/[^/]+\/versions)?|servers(?:\/[^/]+(?:\/(?:console|logs(?:\/[^/]+)?|players|worlds|backups|tunnel|options|eula\/raw|content\/(?:installed|search|settings)))?)?)$/;

/** Rights of the caller of a route that already passed the middleware. */
export function currentAccess(c: Context): Access | null {
  const { isLocal } = getRequestContext(c.req.raw);
  return resolveAccess(isLocal, extractToken((name) => c.req.header(name)));
}

/** Why a signed-in caller may not do this, or null when it may. */
function refusal({ role, permissions }: Access, method: string, reqPath: string): string | null {
  if (role === 'admin') return null;
  if (role === 'viewer') {
    if (method !== 'GET' && method !== 'HEAD') return 'Viewer role is read-only';
    return VIEWER_PATHS.test(reqPath) ? null : 'Viewers cannot open or download files';
  }
  const needed = requirementFor(method, reqPath);
  if (needed === 'signed-in') return null;
  if (needed === 'admin') return 'Only an admin can do this';
  return needed.some((p) => permissions?.includes(p))
    ? null
    : 'You do not have permission for this. Ask the admin of this panel.';
}

export async function authMiddleware(c: Context, next: Next) {
  if (PUBLIC_PATHS.has(c.req.path)) return next();
  const access = currentAccess(c);
  if (!access) {
    return c.json(
      {
        error: 'Authentication required',
        authRequired: true,
        setupRequired: authConfig.users.length === 0,
      },
      401
    );
  }
  const refused = refusal(access, c.req.method, c.req.path);
  return refused ? c.json({ error: refused }, 403) : next();
}

export const accessRoutes = new Hono();

accessRoutes.get('/status', (c) => {
  const { isLocal } = getRequestContext(c.req.raw);
  const token = extractToken((name) => c.req.header(name));
  const user = token ? verifyToken(token) : null;
  const required = isLoginRequired(isLocal);
  return c.json({
    enabled: required,
    hasUsers: authConfig.users.length > 0,
    setupRequired: required && authConfig.users.length === 0,
    authenticated: !required || Boolean(user),
    user,
  });
});

function startSession(c: Context, user: StoredUser) {
  const token = signToken(user);
  c.header(
    'Set-Cookie',
    `mc_token=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${7 * 24 * 3600}`
  );
  return c.json({
    ok: true,
    token,
    user: toSession(user),
  });
}

function tooManyAttempts(c: Context, seconds: number) {
  c.header('Retry-After', String(seconds));
  return c.json({ error: `Too many failed attempts. Try again in ${seconds} s.` }, 429);
}

accessRoutes.post('/login', async (c) => {
  const { clientIp } = getRequestContext(c.req.raw);
  const wait = throttle.retryAfter(clientIp);
  if (wait > 0) return tooManyAttempts(c, wait);

  const body = (await c.req.json()) as { username?: string; password?: string };
  const username = body.username?.trim().toLowerCase();
  const password = body.password ?? '';
  // Counted up front, so parallel guesses cannot slip through while hashing runs
  throttle.fail(clientIp);
  const user = authConfig.users.find((u) => u.username.toLowerCase() === username);
  // Hash even for unknown names, so timing does not reveal which users exist
  const hash = await hashPassword(password, user?.salt ?? 'unknown-user');
  if (!user || !safeEqual(hash, user.hash)) {
    return c.json({ error: 'Invalid username or password' }, 401);
  }
  throttle.succeed(clientIp);
  return startSession(c, user);
});

/** Creates the first admin. From another device it needs the code stored on the host. */
accessRoutes.post('/setup', async (c) => {
  const { clientIp, isLocal } = getRequestContext(c.req.raw);
  if (authConfig.users.length > 0) {
    return c.json({ error: 'The panel is already set up. Sign in instead.' }, 409);
  }
  const wait = throttle.retryAfter(clientIp);
  if (wait > 0) return tooManyAttempts(c, wait);

  const body = (await c.req.json()) as { username?: string; password?: string; code?: string };
  if (!isLocal) {
    const setup = ensureSetupCode();
    if (!setup) {
      return c.json({ error: 'Open MCSOA on this device and add a user under Access first' }, 403);
    }
    if ( !safeEqual((body.code ?? '').trim().toUpperCase(), setup.code)) {
      throttle.fail(clientIp);
      return c.json({ error: 'Wrong setup code' }, 403);
    }
  }
  const username = body.username?.trim();
  const password = body.password ?? '';
  if (!username || password.length < MIN_PASSWORD_LENGTH) {
    return c.json(
      { error: `Username and password (min ${MIN_PASSWORD_LENGTH} chars) are required` },
      400
    );
  }
  const user = await createStoredUser(username, password, 'admin');
  if (authConfig.users.length > 0) {
    return c.json({ error: 'The panel is already set up. Sign in instead.' }, 409);
  }
  authConfig.users.push(user);
  authConfig.enabled = true;
  saveAuth();
  throttle.succeed(clientIp);
  return startSession(c, user);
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
    users: authConfig.users.map(describeUser),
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
    permissions?: unknown;
  };
  const username = body.username?.trim();
  const password = body.password ?? '';
  const isFirstUser = authConfig.users.length === 0;
  // The first user must be able to manage the rest
  const role: UserRole = isFirstUser
    ? 'admin'
    : body.role && ['admin', 'operator', 'viewer'].includes(body.role)
    ? body.role
    : 'operator';

  if (!username || password.length < MIN_PASSWORD_LENGTH) {
    return c.json(
      { error: `Username and password (min ${MIN_PASSWORD_LENGTH} chars) are required` },
      400
    );
  }
  if (authConfig.users.some((u) => u.username.toLowerCase() === username.toLowerCase())) {
    return c.json({ error: 'User already exists' }, 409);
  }

  const user = await createStoredUser(username, password, role);
  const permissions = parsePermissions(body.permissions);
  if (role === 'operator' && permissions) user.permissions = permissions;
  authConfig.users.push(user);
  if (isFirstUser && isLanAccessAllowed()) authConfig.enabled = true;
  saveAuth();

  return c.json({
    enabled: authConfig.enabled,
    user: describeUser(user),
  });
});

/** Changes what a user may do. It applies at once, also to a panel that is already open. */
accessRoutes.patch('/users/:id', async (c) => {
  const user = authConfig.users.find((u) => u.id === c.req.param('id'));
  if (!user) return c.json({ error: 'User not found' }, 404);
  const body = (await c.req.json()) as { role?: UserRole; permissions?: unknown };
  const { role } = body;
  if (!role || !['admin', 'operator', 'viewer'].includes(role)) {
    return c.json({ error: 'Invalid role' }, 400);
  }
  const permissions = parsePermissions(body.permissions);
  if (role === 'operator' && !permissions) return c.json({ error: 'Invalid permissions' }, 400);
  if (role !== 'admin' && !authConfig.users.some((u) => u !== user && u.role === 'admin')) {
    return c.json({ error: 'At least one admin has to remain' }, 400);
  }
  user.role = role;
  user.permissions = role === 'operator' ? permissions! : undefined;
  saveAuth();
  onAccessChange();
  return c.json({ user: describeUser(user) });
});

accessRoutes.delete('/users/:id', (c) => {
  const id = c.req.param('id');
  const before = authConfig.users.length;
  const others = authConfig.users.filter((u) => u.id !== id);
  if (others.length > 0 && !others.some((u) => u.role === 'admin')) {
    return c.json({ error: 'At least one admin has to remain' }, 400);
  }
  authConfig.users = others;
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
