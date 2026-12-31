import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

export const MANIFEST = 'update-manifest.json';

export function gh(...args) {
  return execFileSync('gh', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] });
}

export function readJson(file) {
  // PowerShell may have written a byte order mark
  return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
}

export function writeJson(file, value) {
  fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);
  return file;
}

export function listAssets(tag) {
  try {
    return JSON.parse(gh('release', 'view', tag, '--json', 'assets')).assets.map((a) => a.name);
  } catch {
    return null; // The release does not exist
  }
}

/** Download locations and checksums of the runtimes the apps install on first start. */
export function runtimePins(repo) {
  const pins = readJson(new URL('../release-pins.json', import.meta.url));
  const map = (group, pick) =>
    Object.fromEntries(Object.entries(group).map(([platform, item]) => [platform, pick(item)]));
  const bunBase = `https://github.com/oven-sh/bun/releases/download/${pins.bunVersion}`;
  const rootfsBase = `https://github.com/${repo}/releases/download/${pins.rootfsRelease}`;
  return {
    bunUrls: map(pins.bun, (i) => `${bunBase}/${i.file}`),
    bunSha256: map(pins.bun, (i) => i.sha256),
    rootfsUrls: map(pins.rootfs, (i) => `${rootfsBase}/${i.file}`),
    rootfsSha256: map(pins.rootfs, (i) => i.sha256),
  };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * Several workflows (Core, Android, iOS, Windows, macOS) own a part of one manifest and may
 * finish at the same time. Each uploads only its own part file and rebuilds the manifest from
 * all parts. After a pause it checks the result: if another run overwrote the manifest with an
 * older view, the parts still hold everything and the manifest is rebuilt.
 */
export async function publishPart(tag, name, part, { workDir, settleMs = 8000, attempts = 11 }) {
  const partFile = `part-${name}.json`;
  if (!listAssets(tag)) {
    gh('release', 'create', tag, '--latest=false', '--title', 'MCSOA Core (Latest OTA)',
      '--notes', 'Rolling OTA bundle for the MCSOA apps (no app reinstall required).');
  }
  gh('release', 'upload', tag, writeJson(path.join(workDir, partFile), part), '--clobber');

  let missing = 0;
  for (let attempt = 0; attempt < attempts; attempt++) {
    const dir = fs.mkdtempSync(path.join(workDir, 'round-'));
    const wanted = listAssets(tag).filter((a) => a === MANIFEST || /^part-.+\.json$/.test(a));
    for (const asset of wanted) {
      try {
        gh('release', 'download', tag, '-p', asset, '-D', dir);
      } catch {
        // Replaced by another run at this very moment; the next round sees it
      }
    }
    const read = (f) => (fs.existsSync(path.join(dir, f)) ? readJson(path.join(dir, f)) : null);
    const current = read(MANIFEST);
    // Replacing an asset deletes it first, so a missing manifest is usually one that another run
    // is uploading. Building a new one now would lose every field without a part file.
    if (!current && wanted.some((a) => a !== partFile) && missing++ < 3) {
      await sleep(settleMs);
      continue;
    }
    const merged = { ...current };
    for (const asset of wanted.filter((a) => a !== MANIFEST).sort()) {
      Object.assign(merged, read(asset));
    }
    Object.assign(merged, part);
    if (current && JSON.stringify(current) === JSON.stringify(merged)) return merged;
    gh('release', 'upload', tag, writeJson(path.join(dir, MANIFEST), merged), '--clobber');
    await sleep(settleMs + Math.random() * settleMs);
  }
  throw new Error('The update manifest kept being overwritten by other runs');
}
