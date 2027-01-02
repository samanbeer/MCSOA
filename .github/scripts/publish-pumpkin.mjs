// Usage: node publish-pumpkin.mjs find [version]     prints version=... when there is something new
//        node publish-pumpkin.mjs publish <version> <folder with pumpkin-<name>.tar.gz>
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { gh, listAssets, readJson, writeJson } from './release-lib.mjs';

const UPSTREAM = 'Pumpkin-MC/Pumpkin';
const LIST = 'pumpkin-builds';
const FILE = 'pumpkin.json';
const repo = process.env.GITHUB_REPOSITORY;
const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pumpkin-'));
/** Names of the files of the project for systems that run them as they are. */
const OFFICIAL = { 'win32-x64': 'pumpkin-X64-Windows.exe', 'darwin-arm64': 'pumpkin-ARM64-macOS' };
const OURS = { 'linux-arm': 'armv7', 'linux-arm64': 'arm64', 'linux-x64': 'x64' };

/** "0.3.1+26.4.1-26.70" is made for Minecraft 26.4.1. */
const minecraftOf = (version) => /^\d+(?:\.\d+)+\+(\d+(?:\.\d+)+)-/.exec(version)?.[1];

function readList() {
  if (!listAssets(LIST)?.includes(FILE)) return { releases: [] };
  gh('release', 'download', LIST, '-p', FILE, '-D', workDir, '--clobber');
  return readJson(path.join(workDir, FILE));
}

const [action, wanted, folder] = process.argv.slice(2);
if (action === 'find') {
  // The latest release is never one marked as a test
  const version = wanted || gh('api', `repos/${UPSTREAM}/releases/latest`, '--jq', '.tag_name').trim();
  if (!minecraftOf(version)) throw new Error(`Unexpected version: ${version}`);
  const known = readList().releases.some((r) => r.version === version);
  console.error(known ? `${version} is published already` : `${version} is new`);
  if (!known || wanted) console.log(`version=${version}`);
} else if (action === 'publish') {
  const version = wanted;
  const builds = {};
  const tag = `pumpkin-${version.replace(/[^\w.-]/g, '-')}-${process.env.GITHUB_RUN_NUMBER}`;
  const files = [];
  for (const [platform, name] of Object.entries(OURS)) {
    const file = path.join(folder, `pumpkin-${name}.tar.gz`);
    files.push(file);
    builds[platform] = {
      url: `https://github.com/${repo}/releases/download/${tag}/${path.basename(file)}`,
      sha256: crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex'),
      size: fs.statSync(file).size,
    };
  }
  const assets = JSON.parse(
    gh('api', `repos/${UPSTREAM}/releases/tags/${encodeURIComponent(version)}`)
  ).assets;
  for (const [platform, name] of Object.entries(OFFICIAL)) {
    const asset = assets.find((a) => a.name === name);
    const sha256 = asset?.digest?.replace('sha256:', '');
    if (!/^[0-9a-f]{64}$/.test(sha256 ?? '')) throw new Error(`No checksum of ${name}`);
    builds[platform] = { url: asset.browser_download_url, sha256, size: asset.size };
  }

  const notes = `Used by MCSOA; you do not need to download it yourself.

[Pumpkin](https://github.com/${UPSTREAM}) ${version} (GPL v3), built by MCSOA from the tag \`${version}\` for Linux and Android. The changes and the exact steps are in \`.github/workflows/pumpkin.yml\`. Thanks to the Pumpkin-MC team! Please report problems with these builds to MCSOA, not to them.`;
  const target = process.env.GITHUB_SHA;
  gh('release', 'create', tag, ...files, '--target', target, '--prerelease', '--latest=false',
    '--title', `Pumpkin ${version} (component of MCSOA)`, '--notes', notes);

  // Older versions stay, servers keep using them until somebody updates
  const list = readList();
  const releases = [
    { minecraft: minecraftOf(version), version, builds },
    ...list.releases.filter((r) => r.version !== version),
  ];
  if (!listAssets(LIST)) {
    gh('release', 'create', LIST, '--prerelease', '--latest=false', '--title',
      'Versions of Pumpkin offered by MCSOA', '--notes', 'A list that the MCSOA apps read.');
  }
  gh('release', 'upload', LIST, writeJson(path.join(workDir, FILE), { releases }), '--clobber');
  console.log(JSON.stringify(releases[0], null, 2));
} else {
  throw new Error(`Unknown action: ${action}`);
}
