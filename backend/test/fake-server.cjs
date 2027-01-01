// Stands in for a Minecraft server: enough console behaviour for the manager to work with.
const fs = require('node:fs');
let saving = true;
console.log('[Server thread/INFO]: Done (1.0s)! For help, type "help"');
fs.writeFileSync('commands.txt', '');
require('node:readline')
  .createInterface({ input: process.stdin })
  .on('line', (line) => {
    fs.appendFileSync('commands.txt', `${line}\n`);
    if (line === 'save-off') saving = false;
    if (line === 'save-on') saving = true;
    if (line === 'save-all flush' && !process.argv.includes('--never-saves')) {
      setTimeout(() => {
        fs.writeFileSync('world/level.dat', saving ? 'UNSAFE' : 'flushed');
        console.log('[Server thread/INFO]: Saved the game');
      }, 100);
    }
    const players = process.argv.includes('--hidden-player') ? 1 : 0;
    if (line === 'list') console.log(`[INFO]: There are ${players} of a max of 20 players online:`);
    if (line === 'stop') setTimeout(() => process.exit(0), 300);
    if (line === 'crash') process.exit(1);
  });
