import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ServerConfig } from './types.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Resolve project root whether running from backend/src or backend/dist
export const PROJECT_ROOT = path.resolve(__dirname, '..', '..');
export const DATA_DIR = process.env.MC_DATA_DIR
  ? path.resolve(process.env.MC_DATA_DIR)
  : path.join(PROJECT_ROOT, 'data');
export const SERVERS_DIR = path.join(DATA_DIR, 'servers');
export const RUNTIMES_DIR = path.join(DATA_DIR, 'runtimes');
const STORE_FILE = path.join(DATA_DIR, 'servers.json');

export function ensureDataDirs(): void {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.mkdirSync(SERVERS_DIR, { recursive: true });
  fs.mkdirSync(RUNTIMES_DIR, { recursive: true });
}

export function getServerDir(id: string): string {
  const safeId = id.replace(/[^a-zA-Z0-9_-]/g, '');
  return path.join(SERVERS_DIR, safeId);
}

class ServerStore {
  private servers: Map<string, ServerConfig> = new Map();

  constructor() {
    ensureDataDirs();
    this.load();
  }

  private load(): void {
    if (!fs.existsSync(STORE_FILE)) {
      this.servers.clear();
      return;
    }
    try {
      const raw = fs.readFileSync(STORE_FILE, 'utf-8');
      const list: ServerConfig[] = JSON.parse(raw);
      this.servers.clear();
      for (const item of list) {
        this.servers.set(item.id, item);
      }
    } catch (err) {
      console.error('[store] Failed to read servers.json:', err);
    }
  }

  private save(): void {
    ensureDataDirs();
    const list = Array.from(this.servers.values());
    const tmp = `${STORE_FILE}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(list, null, 2), 'utf-8');
    fs.renameSync(tmp, STORE_FILE);
  }

  list(): ServerConfig[] {
    return Array.from(this.servers.values()).sort((a, b) =>
      a.createdAt.localeCompare(b.createdAt)
    );
  }

  get(id: string): ServerConfig | undefined {
    return this.servers.get(id);
  }

  has(id: string): boolean {
    return this.servers.has(id);
  }

  create(config: ServerConfig): ServerConfig {
    this.servers.set(config.id, config);
    fs.mkdirSync(getServerDir(config.id), { recursive: true });
    this.save();
    return config;
  }

  update(id: string, patch: Partial<ServerConfig>): ServerConfig | undefined {
    const existing = this.servers.get(id);
    if (!existing) return undefined;
    const updated: ServerConfig = { ...existing, ...patch, id: existing.id };
    this.servers.set(id, updated);
    this.save();
    return updated;
  }

  delete(id: string): boolean {
    const existed = this.servers.delete(id);
    if (existed) {
      this.save();
      const dir = getServerDir(id);
      if (fs.existsSync(dir)) {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    }
    return existed;
  }

  generateId(name: string): string {
    const slug = name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 24) || 'server';
    let candidate = slug;
    let counter = 2;
    while (this.servers.has(candidate)) {
      candidate = `${slug}-${counter++}`;
    }
    return candidate;
  }

  nextFreePort(): number {
    const used = new Set(Array.from(this.servers.values()).map((s) => s.port));
    let port = 25565;
    while (used.has(port)) {
      port++;
    }
    return port;
  }
}

export const store = new ServerStore();
