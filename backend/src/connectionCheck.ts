import net from 'node:net';
import { DEFAULT_RELAY_HOST } from './relayClient.js';
import { detectLanIp } from './system.js';

/*
 * Times how long it takes to reach the router and the server of the public addresses. Opening a
 * connection takes one round trip, the same as a ping, which phones do not allow to apps.
 */
const ROUNDS = 10;
const PAUSE_MS = 120;
const TIMEOUT_MS = 1500;
const KEEP_MS = 5_000;
const ROUTER_PORTS = [80, 53, 443];

export type Rating = 'good' | 'fair' | 'bad';

export interface Ping {
  /** Usual time in milliseconds. */
  ms: number;
  /** How much longer it sometimes takes. Large swings feel like lag. */
  jitter: number;
  lostPercent: number;
  rating: Rating;
}

export interface Connection {
  /** Null when the router does not answer, which alone is no problem. */
  router: Ping | null;
  internet: Ping | null;
  rating: Rating;
  advice: string;
}

/** Milliseconds until the other side reacts. A refusal is an answer too. Null: no answer. */
export function timeConnect(host: string, port: number, timeoutMs = TIMEOUT_MS): Promise<number | null> {
  return new Promise((resolve) => {
    const startedAt = performance.now();
    const socket = net.connect({ host, port });
    const finish = (answered: boolean) => {
      clearTimeout(timer);
      socket.destroy();
      resolve(answered ? performance.now() - startedAt : null);
    };
    const timer = setTimeout(() => finish(false), timeoutMs);
    socket.once('connect', () => finish(true));
    socket.once('error', (err: NodeJS.ErrnoException) => finish(err.code === 'ECONNREFUSED'));
  });
}

const LIMITS = {
  router: { good: { ms: 15, jitter: 25 }, fair: { ms: 40, jitter: 80 } },
  internet: { good: { ms: 60, jitter: 40 }, fair: { ms: 130, jitter: 100 } },
};

/** Null when nothing answered at all. */
export function summarize(times: Array<number | null>, kind: keyof typeof LIMITS): Ping | null {
  const answered = times.filter((t) => t !== null).sort((a, b) => a - b);
  if (answered.length === 0) return null;
  const middle = answered[Math.floor((answered.length - 1) / 2)];
  // One single outlier can happen anywhere
  const slow = answered[Math.max(0, answered.length - 2)];
  const jitter = slow - middle;
  const lostPercent = Math.round(((times.length - answered.length) / times.length) * 100);
  const within = ({ ms, jitter: swing }: { ms: number; jitter: number }) =>
    middle <= ms && jitter <= swing;
  const { good, fair } = LIMITS[kind];
  let rating: Rating = 'bad';
  if (lostPercent === 0 && within(good)) rating = 'good';
  else if (lostPercent <= 10 && within(fair)) rating = 'fair';
  return { ms: Math.round(middle), jitter: Math.round(jitter), lostPercent, rating };
}

export function judge(router: Ping | null, internet: Ping | null): Connection {
  const result = (rating: Rating, advice: string) => ({ router, internet, rating, advice });
  if (router && router.rating !== 'good') {
    return result(
      router.rating,
      'The connection to your router is slow or unstable. Move the device closer to it, use 5 GHz Wi-Fi or a cable.'
    );
  }
  if (!internet) {
    return result(
      'bad',
      'The internet did not answer. Friends on the same Wi-Fi can still join, others cannot.'
    );
  }
  if (internet.rating !== 'good') {
    return result(
      internet.rating,
      'The internet connection is slow or unstable. Players from elsewhere may lag, those on the same Wi-Fi should be fine. Pause downloads and streaming.'
    );
  }
  return result('good', 'The connection is fine for a server.');
}

async function measure(host: string, port: number): Promise<Array<number | null>> {
  const times: Array<number | null> = [];
  for (let i = 0; i < ROUNDS; i++) {
    times.push(await timeConnect(host, port));
    // Nobody there: more waiting would not tell anything new
    if (i === 2 && times.every((t) => t === null)) break;
    await new Promise((r) => setTimeout(r, PAUSE_MS));
  }
  return times;
}

async function measureRouter(): Promise<Ping | null> {
  // Home routers nearly always have the first address of the network
  const host = detectLanIp().replace(/\.\d+$/, '.1');
  if (host.startsWith('127.') || net.isIP(host) !== 4) return null;
  const answers = await Promise.all(ROUTER_PORTS.map((port) => timeConnect(host, port, 800)));
  const index = answers.findIndex((t) => t !== null);
  return index < 0 ? null : summarize(await measure(host, ROUTER_PORTS[index]), 'router');
}

async function measureInternet(): Promise<Ping | null> {
  const url = new URL(
    /^\w+:\/\//.test(DEFAULT_RELAY_HOST) ? DEFAULT_RELAY_HOST : `ws://${DEFAULT_RELAY_HOST}`
  );
  const port = Number(url.port) || (/^(?:wss|https):$/.test(url.protocol) ? 443 : 80);
  await timeConnect(url.hostname, port); // Looks the name up, which would spoil the first result
  return summarize(await measure(url.hostname, port), 'internet');
}

let last: { at: number; result: Promise<Connection> } | null = null;

export function checkConnection(): Promise<Connection> {
  if (!last || Date.now() - last.at > KEEP_MS) {
    // One after the other, so that they do not slow each other down
    const result = measureRouter().then(async (router) => judge(router, await measureInternet()));
    last = { at: Date.now(), result };
  }
  return last.result;
}
