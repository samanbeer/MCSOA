/** Limits password guessing: after a few failures, each further one doubles the wait. */
const FREE_ATTEMPTS = 5;
const BASE_DELAY_MS = 30_000;
const MAX_DELAY_MS = 15 * 60_000;
const FORGET_AFTER_MS = 60 * 60_000;
const MAX_KEYS = 5_000;

interface Entry {
  failures: number;
  lastFailure: number;
  blockedUntil: number;
}

export class LoginThrottle {
  private entries = new Map<string, Entry>();

  constructor(private now: () => number = Date.now) {}

  /** Seconds the caller still has to wait, or 0 when it may try. */
  retryAfter(key: string): number {
    const entry = this.entries.get(key);
    if (!entry) return 0;
    return Math.max(0, Math.ceil((entry.blockedUntil - this.now()) / 1000));
  }

  fail(key: string): void {
    const now = this.now();
    if (this.entries.size >= MAX_KEYS) this.prune(now);
    const prev = this.entries.get(key);
    const failures = prev && now - prev.lastFailure < FORGET_AFTER_MS ? prev.failures + 1 : 1;
    const over = failures - FREE_ATTEMPTS;
    const delay = over < 0 ? 0 : Math.min(MAX_DELAY_MS, BASE_DELAY_MS * 2 ** over);
    this.entries.set(key, { failures, lastFailure: now, blockedUntil: now + delay });
  }

  succeed(key: string): void {
    this.entries.delete(key);
  }

  private prune(now: number): void {
    for (const [key, entry] of this.entries) {
      if (now - entry.lastFailure >= FORGET_AFTER_MS) this.entries.delete(key);
    }
    while (this.entries.size >= MAX_KEYS) {
      this.entries.delete(this.entries.keys().next().value!);
    }
  }
}
