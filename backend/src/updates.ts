import { getLatestBuild } from './software/index.js';
import { serverManager } from './serverManager.js';
import { store } from './store.js';

const FIRST_CHECK_MS = 60_000;
const CHECK_INTERVAL_MS = 6 * 3600_000;

/** Looks for newer builds of the installed Minecraft versions and offers them in the dashboard. */
async function checkAll(): Promise<void> {
  for (const cfg of store.list()) {
    if (cfg.autoUpdate === 'off' || !cfg.jarFile) continue;
    try {
      const latest = await getLatestBuild(cfg.software, cfg.version);
      serverManager.setAvailableBuild(cfg.id, latest);
    } catch {
      // Offline or the source is down; the next round tries again
    }
  }
}

export function startUpdateChecker(): void {
  setTimeout(() => void checkAll(), FIRST_CHECK_MS).unref();
  setInterval(() => void checkAll(), CHECK_INTERVAL_MS).unref();
}
