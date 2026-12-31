import crypto from 'node:crypto';

/**
 * Who is making a request, decided once at the HTTP/WebSocket entry point where the peer
 * address is known, and read later by the auth middleware.
 */
export interface RequestContext {
  /** Address used for rate limiting. */
  clientIp: string;
  /** True only for a browser or app on this very device, addressing it by a loopback name. */
  isLocal: boolean;
}

/**
 * On a phone every installed app can reach 127.0.0.1. The Android and iOS apps therefore start the
 * backend with a secret and send it along; loopback alone proves nothing there. Removed from the
 * environment so that Minecraft servers do not inherit it.
 */
const LOCAL_SECRET = process.env.MCSOA_LOCAL_SECRET ?? '';
delete process.env.MCSOA_LOCAL_SECRET;

type HeaderGetter = (name: string) => string | null | undefined;

const contexts = new WeakMap<Request, RequestContext>();

export function isLoopbackIp(rawIp: string | null | undefined): boolean {
  if (!rawIp) return false;
  const ip = rawIp.trim().replace(/^::ffff:/i, '');
  return ip === '::1' || ip === 'localhost' || /^127(?:\.\d{1,3}){3}$/.test(ip);
}

/** Checking the Host header stops DNS rebinding: a foreign domain that resolves to 127.0.0.1. */
function isLoopbackHost(host: string | null | undefined): boolean {
  if (!host) return true; // Browsers always send Host; plain local tools may not.
  const name = host.trim().toLowerCase().replace(/:\d+$/, '').replace(/^\[|\]$/g, '');
  return name === 'localhost' || name.endsWith('.localhost') || isLoopbackIp(name);
}

function hasLocalSecret(header: HeaderGetter): boolean {
  if (!LOCAL_SECRET) return true;
  const sent =
    header('x-mcsoa-local') ?? (header('cookie') ?? '').match(/(?:^|;\s*)mc_local=([^;]+)/)?.[1];
  const digest = (s: string) => crypto.createHash('sha256').update(s).digest();
  return Boolean(sent) && crypto.timingSafeEqual(digest(sent!), digest(LOCAL_SECRET));
}

export function describeRequest(
  peerIp: string | null | undefined,
  header: HeaderGetter
): RequestContext {
  const forwarded = header('x-forwarded-for');
  const viaProxy = Boolean(forwarded || header('forwarded'));
  const peerIsLoopback = isLoopbackIp(peerIp);
  // Only a proxy on this device is trusted to name the client.
  const clientIp =
    peerIsLoopback && forwarded
      ? forwarded.split(',').pop()!.trim()
      : (peerIp ?? 'unknown').replace(/^::ffff:/i, '');
  return {
    clientIp,
    isLocal:
      peerIsLoopback && !viaProxy && isLoopbackHost(header('host')) && hasLocalSecret(header),
  };
}

/**
 * Browsers attach Origin to WebSocket handshakes and state-changing requests. A mismatch with
 * the address the panel is served from means another website is trying to drive the panel.
 */
export function isSameOrigin(header: HeaderGetter): boolean {
  const origin = header('origin');
  if (!origin) return true;
  let originHost: string;
  try {
    originHost = new URL(origin).host.toLowerCase();
  } catch {
    return false; // Includes the opaque "null" origin
  }
  return [header('host'), header('x-forwarded-host')].some((h) => h?.toLowerCase() === originHost);
}

export function setRequestContext(req: Request, ctx: RequestContext): void {
  contexts.set(req, ctx);
}

/** Unknown requests are treated as remote, so a missing context can never grant access. */
export function getRequestContext(req: Request): RequestContext {
  return contexts.get(req) ?? { clientIp: 'unknown', isLocal: false };
}
