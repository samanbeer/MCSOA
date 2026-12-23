import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

export const CLIENT_ONLY_PATTERNS: RegExp[] = [
  /^missingmodschecker/i,
  /^continuity[-_]/i,
  /^indium[-_]/i,
  /^oculus[-_]/i,
  /^iris[-_]/i,
  /^embeddium[-_]/i,
  /^rubidium[-_]/i,
  /^sodium[-_]/i,
  /^sodium-extra/i,
  /^reeses[-_]sodium/i,
  /^entity_texture_features/i,
  /^entity_model_features/i,
  /^3dskinlayers/i,
  /^skinlayers3d/i,
  /^immediatelyfast/i,
  /^dynamic-fps/i,
  /^dynamicfps/i,
  /^blur[-_]/i,
  /^legendarytooltips/i,
  /^appleskin/i,
  /^drippyloadingscreen/i,
  /^fancymenu/i,
  /^betterf3/i,
  /^chat_heads/i,
  /^lambdynamiclights/i,
];

/**
 * Lightweight zero-dependency ZIP entry reader for JAR metadata files
 * (fabric.mod.json, META-INF/mods.toml, META-INF/neoforge.mods.toml).
 */
function readZipTextEntry(jarPath: string, targetNames: string[]): { name: string; text: string } | null {
  try {
    const buf = fs.readFileSync(jarPath);
    // Locate End of Central Directory (EOCD) signature 0x06054b50 from end
    const minPos = Math.max(0, buf.length - 65557);
    let eocdOffset = -1;
    for (let i = buf.length - 22; i >= minPos; i--) {
      if (buf.readUInt32LE(i) === 0x06054b50) {
        eocdOffset = i;
        break;
      }
    }
    if (eocdOffset === -1) return null;

    const cdSize = buf.readUInt32LE(eocdOffset + 12);
    const cdOffset = buf.readUInt32LE(eocdOffset + 16);
    const cdEnd = cdOffset + cdSize;
    const targetsLower = new Set(targetNames.map((n) => n.toLowerCase()));

    let pos = cdOffset;
    while (pos + 46 <= cdEnd && pos + 46 <= buf.length) {
      if (buf.readUInt32LE(pos) !== 0x02014b50) break;
      const compression = buf.readUInt16LE(pos + 10);
      const compSize = buf.readUInt32LE(pos + 20);
      const nameLen = buf.readUInt16LE(pos + 28);
      const extraLen = buf.readUInt16LE(pos + 30);
      const commentLen = buf.readUInt16LE(pos + 32);
      const localHeaderOffset = buf.readUInt32LE(pos + 42);

      const entryName = buf.toString('utf-8', pos + 46, pos + 46 + nameLen);
      pos += 46 + nameLen + extraLen + commentLen;

      if (!targetsLower.has(entryName.toLowerCase())) continue;
      if (localHeaderOffset + 30 > buf.length) continue;
      if (buf.readUInt32LE(localHeaderOffset) !== 0x04034b50) continue;

      const lhNameLen = buf.readUInt16LE(localHeaderOffset + 26);
      const lhExtraLen = buf.readUInt16LE(localHeaderOffset + 28);
      const dataStart = localHeaderOffset + 30 + lhNameLen + lhExtraLen;
      const dataEnd = dataStart + compSize;
      if (dataEnd > buf.length) continue;

      const raw = buf.subarray(dataStart, dataEnd);
      if (compression === 0) {
        return { name: entryName, text: raw.toString('utf-8') };
      }
      if (compression === 8) {
        return { name: entryName, text: zlib.inflateRawSync(raw).toString('utf-8') };
      }
    }
  } catch {
    // Ignore malformed JARs
  }
  return null;
}

export function isClientOnlyModJar(jarPath: string): { clientOnly: boolean; reason?: string } {
  const filename = path.basename(jarPath);

  if (CLIENT_ONLY_PATTERNS.some((rx) => rx.test(filename))) {
    return { clientOnly: true, reason: 'known client-only mod' };
  }

  const meta = readZipTextEntry(jarPath, [
    'fabric.mod.json',
    'quilt.mod.json',
    'META-INF/mods.toml',
    'META-INF/neoforge.mods.toml',
  ]);

  if (!meta) return { clientOnly: false };

  const lowerName = meta.name.toLowerCase();
  if (lowerName.endsWith('fabric.mod.json') || lowerName.endsWith('quilt.mod.json')) {
    try {
      const parsed = JSON.parse(meta.text) as { environment?: string };
      if (parsed.environment?.toLowerCase() === 'client') {
        return { clientOnly: true, reason: 'fabric.mod.json environment=client' };
      }
    } catch {
      // ignore invalid json
    }
  } else if (lowerName.endsWith('.toml')) {
    if (/^\s*clientSideOnly\s*=\s*true\b/m.test(meta.text)) {
      return { clientOnly: true, reason: 'mods.toml clientSideOnly=true' };
    }
  }

  return { clientOnly: false };
}

export function disableClientOnlyModsInDir(modsDir: string): {
  disabledCount: number;
  disabledFiles: string[];
} {
  if (!fs.existsSync(modsDir)) return { disabledCount: 0, disabledFiles: [] };
  const disabledFiles: string[] = [];

  for (const entry of fs.readdirSync(modsDir)) {
    if (!entry.endsWith('.jar')) continue;
    const full = path.join(modsDir, entry);
    const check = isClientOnlyModJar(full);
    if (check.clientOnly) {
      fs.renameSync(full, path.join(modsDir, `${entry}.disabled`));
      disabledFiles.push(entry);
    }
  }

  return { disabledCount: disabledFiles.length, disabledFiles };
}
