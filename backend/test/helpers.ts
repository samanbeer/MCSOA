import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';

const backendDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// CI also runs these tests on Bun, which the released apps use
const runtime: [string, string[]] =
  process.env.TEST_RUNTIME === 'bun'
    ? ['bun', ['src/index.ts']]
    : [process.execPath, ['--import', 'tsx', 'src/index.ts']];

/** Headers of a request arriving from another device through a proxy on this one. */
export const REMOTE = { 'X-Forwarded-For': '203.0.113.7' };
export const PASSWORD = 'test-password';

export function tempDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'mcsoa-test-'));
}

export function serverConfig(id: string, extra: Record<string, unknown> = {}) {
  return {
    id,
    name: id,
    port: 35565,
    software: 'paper',
    version: '1.21.1',
    jarFile: null,
    memoryMb: 512,
    jvmArgs: '',
    requiredJava: 21,
    autoUpdate: 'off',
    createdAt: '2026-01-01',
    ...extra,
  };
}

async function freePort(): Promise<number> {
  return new Promise((resolve) => {
    const srv = net.createServer().listen(0, '127.0.0.1', () => {
      const { port } = srv.address() as net.AddressInfo;
      srv.close(() => resolve(port));
    });
  });
}

export interface Reply {
  status: number;
  body: any;
  headers: Headers;
}

/** The real backend in its own process, on a free port, with a throwaway data folder. */
export class TestBackend {
  private constructor(
    readonly dataDir: string,
    readonly port: number,
    private child: ChildProcess
  ) {}

  static async start(
    servers = [serverConfig('alpha'), serverConfig('beta')],
    env: Record<string, string> = {}
  ) {
    const dataDir = tempDir();
    for (const s of servers) {
      const dir = path.join(dataDir, 'servers', s.id);
      fs.mkdirSync(path.join(dir, 'world'), { recursive: true });
      fs.writeFileSync(path.join(dir, 'world', 'level.dat'), `level of ${s.id}`);
    }
    fs.writeFileSync(path.join(dataDir, 'servers.json'), JSON.stringify(servers));
    const port = await freePort();
    const child = spawn(...runtime, {
      cwd: backendDir,
      env: {
        ...process.env,
        MC_DATA_DIR: dataDir,
        MCSOA_TELEMETRY: '0',
        MCSOA_MOBILE: '',
        HOST: '127.0.0.1',
        PORT: String(port),
        ...env,
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let log = '';
    child.stdout!.on('data', (d) => (log += d));
    child.stderr!.on('data', (d) => (log += d));
    const backend = new TestBackend(dataDir, port, child);
    for (let i = 0; i < 150; i++) {
      if (child.exitCode !== null) break;
      const up = await fetch(`http://127.0.0.1:${port}/api/health`).then(
        (r) => r.ok,
        () => false
      );
      if (up) return backend;
      await new Promise((r) => setTimeout(r, 100));
    }
    child.kill();
    throw new Error(`Backend did not start:\n${log}`);
  }

  serverPath(...parts: string[]): string {
    return path.join(this.dataDir, 'servers', ...parts);
  }

  async call(
    method: string,
    url: string,
    body?: unknown,
    headers: Record<string, string> = {}
  ): Promise<Reply> {
    const res = await fetch(`http://127.0.0.1:${this.port}${url}`, {
      method,
      headers: { 'Content-Type': 'application/json', ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await res.text();
    let parsed: unknown = text;
    try {
      parsed = JSON.parse(text);
    } catch {
      // Plain text reply
    }
    return { status: res.status, body: parsed, headers: res.headers };
  }

  async login(username: string): Promise<{ Authorization: string }> {
    const res = await this.call('POST', '/api/auth/login', { username, password: PASSWORD });
    if (res.status !== 200) throw new Error(`Login failed: ${JSON.stringify(res.body)}`);
    return { Authorization: `Bearer ${res.body.token}` };
  }

  /** Resolves to an open socket, or null when the handshake was refused. */
  async socket(headers: Record<string, string> = {}): Promise<WebSocket | null> {
    const ws = new WebSocket(`ws://127.0.0.1:${this.port}/ws`, { headers });
    return new Promise((resolve) => {
      ws.once('open', () => resolve(ws));
      ws.once('error', () => resolve(null));
    });
  }

  async stop(): Promise<void> {
    if (this.child.exitCode === null) {
      const exited = new Promise((r) => this.child.once('exit', r));
      this.child.kill();
      await exited;
    }
    fs.rmSync(this.dataDir, { recursive: true, force: true, maxRetries: 5 });
  }
}
