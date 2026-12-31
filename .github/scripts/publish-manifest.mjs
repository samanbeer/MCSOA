// Usage: node publish-manifest.mjs <part name> key=value ... ("key:=123" stores a number)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { publishPart } from './release-lib.mjs';

const [name, ...pairs] = process.argv.slice(2);
const part = {};
for (const pair of pairs) {
  const [, key, isNumber, value] = pair.match(/^(\w+)(:?)=([\s\S]*)$/) ?? [];
  if (!key || (isNumber && !Number.isInteger(Number(value)))) throw new Error(`Invalid: ${pair}`);
  part[key] = isNumber ? Number(value) : value;
}
if (!/^[a-z]+$/.test(name ?? '') || pairs.length === 0) throw new Error('Nothing to publish');

const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'manifest-'));
console.log(await publishPart('core-latest', name, part, { workDir }));
