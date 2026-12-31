// Usage: node publish-core.mjs beta <bundle.tar.gz> <version>   (changelog in CORE_CHANGELOG)
//        node publish-core.mjs promote                          (beta becomes stable, same file)
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { gh, listAssets, MANIFEST, publishPart, readJson, runtimePins, writeJson } from './release-lib.mjs';

const BUNDLE = 'mcsoa-core.tar.gz';
const BETA = 'core-beta';
const STABLE = 'core-latest';
const repo = process.env.GITHUB_REPOSITORY;
const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'core-'));
const sha256 = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');

const describe = (tag, version, sha, changelog) => ({
  coreVersion: version,
  coreUrl: `https://github.com/${repo}/releases/download/${tag}/${BUNDLE}?v=${version}`,
  coreSha256: sha,
  coreChangelog: changelog,
});

const [action, bundle, version] = process.argv.slice(2);
if (action === 'beta') {
  if (!listAssets(BETA)) {
    gh('release', 'create', BETA, '--prerelease', '--title', 'MCSOA Core (Beta channel)',
      '--notes', 'Built from every change on main. Promoted to all users by hand.');
  }
  const manifest = describe(BETA, version, sha256(bundle), process.env.CORE_CHANGELOG ?? '');
  // The bundle goes first, so no client reads a manifest that points to an older one
  gh('release', 'upload', BETA, bundle, '--clobber');
  gh('release', 'upload', BETA, writeJson(path.join(workDir, MANIFEST), manifest), '--clobber');
  console.log(manifest);
} else if (action === 'promote') {
  gh('release', 'download', BETA, '-p', BUNDLE, '-p', MANIFEST, '-D', workDir);
  const beta = readJson(path.join(workDir, MANIFEST));
  const file = path.join(workDir, BUNDLE);
  if (sha256(file) !== beta.coreSha256) {
    throw new Error('The beta bundle and its manifest do not match; is a build still running?');
  }
  gh('release', 'upload', STABLE, file, '--clobber');
  const part = {
    ...describe(STABLE, beta.coreVersion, beta.coreSha256, process.env.CORE_CHANGELOG || beta.coreChangelog),
    ...runtimePins(repo),
  };
  console.log(await publishPart(STABLE, 'core', part, { workDir }));
} else {
  throw new Error(`Unknown action: ${action}`);
}
