import fs from 'node:fs';
import path from 'node:path';

export const DEFAULT_SERVER_PROPERTIES: Record<string, string> = {
  'server-port': '25565',
  'max-players': '20',
  gamemode: 'survival',
  difficulty: 'easy',
  'white-list': 'false',
  'online-mode': 'true',
  pvp: 'true',
  'enable-command-block': 'false',
  'allow-flight': 'false',
  'spawn-animals': 'true',
  'spawn-monsters': 'true',
  'spawn-npcs': 'true',
  'allow-nether': 'true',
  'force-gamemode': 'false',
  'spawn-protection': '16',
  'view-distance': '10',
  'simulation-distance': '8',
  'level-name': 'world',
  'level-seed': '',
  'level-type': 'minecraft:normal',
  motd: 'A Minecraft Server powered by MCSOA',
  'hardcore': 'false',
  'resource-pack': '',
  'enforce-whitelist': 'false',
  'enable-status': 'true',
  'enable-query': 'false',
};

export function parseProperties(content: string): Record<string, string> {
  const result: Record<string, string> = {};
  const lines = content.split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#') || line.startsWith('!')) continue;
    const eqIdx = line.indexOf('=');
    if (eqIdx === -1) continue;
    const key = line.slice(0, eqIdx).trim();
    const val = line.slice(eqIdx + 1).trim().replace(/\\([!:=])/g, '$1');
    if (key) {
      result[key] = val;
    }
  }
  return result;
}

export function readServerProperties(
  serverDir: string,
  fallbackPort = 25565,
  fallbackName = 'Minecraft Server'
): Record<string, string> {
  const propPath = path.join(serverDir, 'server.properties');
  const defaults: Record<string, string> = {
    ...DEFAULT_SERVER_PROPERTIES,
    'server-port': String(fallbackPort),
    motd: `Welcome to ${fallbackName} — powered by MCSOA`,
  };

  if (!fs.existsSync(propPath)) {
    return defaults;
  }

  try {
    const content = fs.readFileSync(propPath, 'utf-8');
    return { ...defaults, ...parseProperties(content) };
  } catch {
    return defaults;
  }
}

export function writeServerProperties(
  serverDir: string,
  updates: Record<string, string>,
  fallbackPort = 25565,
  fallbackName = 'Minecraft Server'
): Record<string, string> {
  fs.mkdirSync(serverDir, { recursive: true });
  const propPath = path.join(serverDir, 'server.properties');

  let lines: string[] = [];
  if (fs.existsSync(propPath)) {
    lines = fs.readFileSync(propPath, 'utf-8').split(/\r?\n/);
  } else {
    const initial = {
      ...DEFAULT_SERVER_PROPERTIES,
      'server-port': String(fallbackPort),
      motd: `Welcome to ${fallbackName} — powered by MCSOA`,
      ...updates,
    };
    const body = [
      '# Minecraft server properties',
      `# Managed by MCSOA (Minecraft Server On Anything)`,
      ...Object.entries(initial).map(([k, v]) => `${k}=${v}`),
    ].join('\n');
    fs.writeFileSync(propPath, `${body}\n`, 'utf-8');
    return initial;
  }

  const remaining = new Map<string, string>(Object.entries(updates));
  const outLines: string[] = [];

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith('#') || trimmed.startsWith('!')) {
      outLines.push(rawLine);
      continue;
    }
    const eqIdx = rawLine.indexOf('=');
    if (eqIdx === -1) {
      outLines.push(rawLine);
      continue;
    }
    const key = rawLine.slice(0, eqIdx).trim();
    if (remaining.has(key)) {
      outLines.push(`${key}=${remaining.get(key)}`);
      remaining.delete(key);
    } else {
      outLines.push(rawLine);
    }
  }

  for (const [k, v] of remaining.entries()) {
    outLines.push(`${k}=${v}`);
  }

  fs.writeFileSync(propPath, outLines.join('\n').replace(/\n*$/, '\n'), 'utf-8');
  return readServerProperties(serverDir, fallbackPort, fallbackName);
}

export function isEulaAccepted(serverDir: string): boolean {
  const eulaPath = path.join(serverDir, 'eula.txt');
  if (!fs.existsSync(eulaPath)) return false;
  try {
    return /^\s*eula\s*=\s*true\b/im.test(fs.readFileSync(eulaPath, 'utf-8'));
  } catch {
    return false;
  }
}

export function writeEulaFile(serverDir: string, accepted: boolean): void {
  fs.mkdirSync(serverDir, { recursive: true });
  const eulaPath = path.join(serverDir, 'eula.txt');
  fs.writeFileSync(
    eulaPath,
    `# By changing the setting below to TRUE you are indicating your agreement to Mojang's EULA.\n# https://aka.ms/MinecraftEULA\n# Managed by MCSOA (Minecraft Server On Anything)\neula=${accepted ? 'true' : 'false'}\n`,
    'utf-8'
  );
}

export function ensureEulaAccepted(serverDir: string): void {
  writeEulaFile(serverDir, true);
}
