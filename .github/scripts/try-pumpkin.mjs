// Usage: node try-pumpkin.mjs <program> [program to run it with, such as qemu-arm-static]
// Starts a server, creates a bit of map, and stops it. Fails unless all of it works.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const program = path.resolve(process.argv[2]);
const runner = process.argv.slice(3);
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pumpkin-'));
fs.writeFileSync(
  path.join(dir, 'pumpkin.toml'),
  `[networking.java]
address = "127.0.0.1:25599"
[networking.bedrock]
enabled = false
[world.chunk]
type = "anvil"
[update_checker]
enabled = false
[telemetry]
enabled = false
`
);

const child = spawn(runner[0] ?? program, runner.length ? [...runner.slice(1), program] : [], {
  cwd: dir,
  env: { ...process.env, PUMPKIN_CPUS: '4' },
});
let output = '';
for (const stream of [child.stdout, child.stderr]) {
  stream.on('data', (d) => {
    output += d;
    process.stdout.write(d);
  });
}
const ended = new Promise((resolve) => child.on('close', resolve));
const fail = (why) => {
  console.error(`::error::${why}`);
  child.kill('SIGKILL');
  process.exit(1);
};
child.on('error', (err) => fail(err.message));

// The texts that MCSOA reads from the console
async function expect(pattern, seconds) {
  for (let i = 0; i < seconds * 10; i++) {
    if (pattern.test(output)) return;
    if (child.exitCode !== null) fail(`Ended before ${pattern}`);
    await new Promise((r) => setTimeout(r, 100));
  }
  fail(`No ${pattern} within ${seconds} s`);
}

await expect(/Started server; took \d/, 180);
child.stdin.write('forceload add 0 0 63 63\n');
await expect(/Marked 16 chunks/, 120);
child.stdin.write('tick query\n');
await expect(/Average time per tick: \d/, 60);
child.stdin.write('list\n');
await expect(/There are 0\b/, 60);
child.stdin.write('save-all flush\n');
await expect(/Saved the game/, 180);
child.stdin.write('stop\n');
const timer = setTimeout(() => fail('Does not stop'), 120_000);
const code = await ended;
clearTimeout(timer);
if (code !== 0) fail(`Ended with ${code}`);
const regions = path.join(dir, 'world/dimensions/minecraft/overworld/region');
if (!fs.existsSync(path.join(dir, 'world/level.dat')) || !fs.readdirSync(regions).some((f) => f.endsWith('.mca'))) {
  fail('The world was not saved');
}
console.log('Works');
