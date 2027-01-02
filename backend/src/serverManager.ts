import { execFile, spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { cleanConsoleLine, consoleParts } from './consoleColors.js';
import { analyzeCrash } from './crashAnalyzer.js';
import { applyBoost, hasBoostWork, supportsBoost } from './boost.js';
import { bridgeFetch } from './iosBridge.js';
import { downloadFile, pickChecksum, USER_AGENT } from './download.js';
import { cpus } from './cpu.js';
import { ensureJavaRuntime, inferRequiredJavaForMcVersion } from './javaManager.js';
import { canUseLobby, isLobbyOn } from './lobby/picolimbo.js';
import { pumpkinLine, pumpkinProgram, writePumpkinConfig } from './software/pumpkin.js';
import { relayClient } from './relayClient.js';
import {
  ensureEulaAccepted,
  isEulaAccepted,
  readServerProperties,
  writeEulaFile,
  writeServerProperties,
} from './properties.js';
import { downloadServerSoftware, getLatestBuild } from './software/index.js';
import { getServerDir, store } from './store.js';
import { heapForStart, isWeakPhone, maxHeapMb } from './memory.js';
import { computeOptimalDistances, describeDevice, detectLanIp } from './system.js';
import type {
  ConsoleLine,
  ServerConfig,
  ServerRuntimeState,
  ServerView,
  SoftwareId,
  TpsSample,
  WsEvent,
} from './types.js';

const MAX_CONSOLE_LINES = 500;
const MAX_TPS_SAMPLES = 60;
const RESTART_DELAY_MS = 10_000;
const MAX_RESTARTS = 3;
const RESTART_WINDOW_MS = 15 * 60_000;

type EventListener = (event: WsEvent) => void;

const execFileAsync = promisify(execFile);

async function readProcessMemoryMb(pid: number): Promise<number | null> {
  try {
    if (process.platform === 'linux') {
      const status = fs.readFileSync(`/proc/${pid}/status`, 'utf-8');
      const match = status.match(/^VmRSS:\s+(\d+)\s+kB/m);
      if (match) return Math.round(Number(match[1]) / 1024);
      return null;
    }
    if (process.platform === 'darwin') {
      const { stdout } = await execFileAsync('ps', ['-o', 'rss=', '-p', String(pid)], {
        timeout: 2000,
      });
      const kb = Number(stdout.trim());
      return Number.isFinite(kb) && kb > 0 ? Math.round(kb / 1024) : null;
    }
    if (process.platform === 'win32') {
      const { stdout } = await execFileAsync(
        'tasklist',
        ['/FI', `PID eq ${pid}`, '/FO', 'CSV', '/NH'],
        { timeout: 3000 }
      );
      const cols = stdout.trim().split('","');
      if (cols.length >= 5) {
        const digits = cols[4].replace(/[^\d]/g, '');
        const kb = Number(digits);
        if (Number.isFinite(kb) && kb > 0) return Math.round(kb / 1024);
      }
      return null;
    }
  } catch {
    return null;
  }
  return null;
}

/**
 * Command that reports tick times. /tick came with Minecraft 1.20.3; before that only Paper has
 * something similar, and other servers would answer with an error every few seconds.
 */
export function tickCommand(software: SoftwareId, version: string): string | null {
  const [major = 0, minor = 0, patch = 0] = version.split(/[.-]/).map(Number);
  const hasTick = major > 1 || minor > 20 || (minor === 20 && patch >= 3);
  if (hasTick) return 'tick query';
  return software === 'paper' ? 'tps' : null;
}

export const AIKAR_FLAGS =
  '-XX:+UseG1GC -XX:+ParallelRefProcEnabled -XX:MaxGCPauseMillis=200 -XX:+UnlockExperimentalVMOptions -XX:+DisableExplicitGC -XX:+UseStringDeduplication -XX:G1NewSizePercent=30 -XX:G1MaxNewSizePercent=40 -XX:G1HeapRegionSize=8M -XX:G1ReservePercent=20 -XX:G1MixedGCCountTarget=4 -XX:InitiatingHeapOccupancyPercent=15 -XX:SurvivorRatio=32 -Djava.net.preferIPv4Stack=true';

/** Longest wait for one chunk of the silent generation around the spawn. */
const PREGEN_ANSWER_MS = 30_000;

class ServerManager {
  private states = new Map<string, ServerRuntimeState>();
  private processes = new Map<string, ChildProcessWithoutNullStreams>();
  private bridgeActive = new Set<string>();
  private bridgePollers = new Map<string, NodeJS.Timeout>();
  private consoles = new Map<string, ConsoleLine[]>();
  private tpsHistories = new Map<string, TpsSample[]>();
  private tpsTimers = new Map<string, NodeJS.Timeout>();
  private suppressTpsUntil = new Map<string, number>();
  private suppressPregenUntil = new Map<string, number>();
  private pregenActive = new Set<string>();
  /** Called when the server answers to a forceload command. */
  private pregenAnswers = new Map<string, () => void>();
  private crashRestarts = new Map<string, number[]>();
  /** Servers whose files are being replaced or packed, with what is happening to them. */
  private busyFiles = new Map<string, string>();
  private lineSeq = 1;
  /** Heaps of the running servers. */
  private heaps = new Map<string, number>();
  private listeners = new Set<EventListener>();

  onEvent(listener: EventListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private emit(event: WsEvent): void {
    for (const listener of this.listeners) {
      try {
        listener(event);
      } catch {
        // Ignore individual listener errors
      }
    }
  }

  private getOrInitState(id: string): ServerRuntimeState {
    let state = this.states.get(id);
    if (!state) {
      const cfg = store.get(id);
      const props = cfg
        ? readServerProperties(getServerDir(id), cfg.port, cfg.name)
        : undefined;
      state = {
        status: 'offline',
        playersOnline: 0,
        playersMax: Number(props?.['max-players'] ?? '20') || 20,
        playerNames: [],
        startedAt: null,
        pid: null,
        javaPath: null,
        javaVersion: null,
        installProgress: null,
        lastError: null,
        crashDiagnosis: null,
        tps: null,
        mspt: null,
        memoryUsedMb: null,
        availableBuild: null,
      };
      this.states.set(id, state);
    }
    return state;
  }

  getTpsHistory(id: string): TpsSample[] {
    return this.tpsHistories.get(id) ?? [];
  }

  getAllTpsHistories(): Record<string, TpsSample[]> {
    const out: Record<string, TpsSample[]> = {};
    for (const cfg of store.list()) {
      out[cfg.id] = this.getTpsHistory(cfg.id);
    }
    return out;
  }

  private recordTps(id: string, tps: number, mspt: number | null): void {
    const clamped = Math.max(0, Math.min(20, Math.round(tps * 10) / 10));
    const roundedMspt = mspt !== null ? Math.round(mspt * 10) / 10 : null;
    const state = this.getOrInitState(id);
    const sample: TpsSample = {
      ts: Date.now(),
      tps: clamped,
      mspt: roundedMspt,
      players: state.playersOnline,
    };
    let hist = this.tpsHistories.get(id);
    if (!hist) {
      hist = [];
      this.tpsHistories.set(id, hist);
    }
    hist.push(sample);
    if (hist.length > MAX_TPS_SAMPLES) {
      hist.splice(0, hist.length - MAX_TPS_SAMPLES);
    }
    this.updateState(id, { tps: clamped, mspt: roundedMspt });
    this.emit({ type: 'server:tps', serverId: id, sample });
  }

  private scheduleFirstStartSpawnPregen(id: string): void {
    const cfg = store.get(id);
    if (!cfg || this.pregenActive.has(id)) return;
    const dir = getServerDir(id);
    const markerFile = path.join(dir, '.mcsoa-pregen-done');
    if (fs.existsSync(markerFile)) return;

    this.pregenActive.add(id);
    void (async () => {
      try {
        const props = readServerProperties(dir, cfg.port, cfg.name);
        const parsedVd = Number(props['view-distance'] ?? '10');
        const radius = Math.max(2, Math.min(12, Number.isFinite(parsedVd) ? Math.floor(parsedVd) : 10));
        const isMobile = process.env.MCSOA_MOBILE === '1';

        // Generate 1 chunk at a time from spawn center outward so Paper's synchronous
        // setChunkForced() NEVER stalls the main server thread or triggers the 15s watchdog.
        const chunks: Array<{ bx: number; bz: number; dist: number }> = [];
        for (let cx = -radius; cx <= radius; cx++) {
          for (let cz = -radius; cz <= radius; cz++) {
            // Skip immediate spawn chunks (-2..2) already generated by Minecraft on boot
            if (Math.abs(cx) <= 2 && Math.abs(cz) <= 2) continue;
            chunks.push({
              bx: cx * 16,
              bz: cz * 16,
              dist: Math.hypot(cx, cz),
            });
          }
        }
        chunks.sort((a, b) => a.dist - b.dist);

        // Give server 2.5s to settle right after Done!
        await new Promise((r) => setTimeout(r, 2500));

        for (const ch of chunks) {
          const child = this.processes.get(id);
          const st = this.getOrInitState(id);
          if (!child || child.killed || st.status !== 'online') return;

          // Throttle gently if players are online or TPS dipped so gameplay stays smooth
          const busy = st.playersOnline > 0 || (st.tps !== null && st.tps < 17);
          const stepDelay = busy ? 1200 : isMobile ? 450 : 250;

          // A slow phone needs seconds for a chunk. Without waiting for it, the commands would
          // pile up and hang the server until all of them are done.
          this.suppressPregenUntil.set(id, Date.now() + PREGEN_ANSWER_MS);
          const sentAt = Date.now();
          const answered = new Promise<void>((resolve) => {
            this.pregenAnswers.set(id, resolve);
            setTimeout(resolve, PREGEN_ANSWER_MS).unref();
          });
          try {
            child.stdin.write(`forceload add ${ch.bx} ${ch.bz}\n`);
          } catch {
            return;
          }
          await answered;
          // Leaves the players at least as much time as the chunk took
          await new Promise((r) => setTimeout(r, Math.max(stepDelay, Date.now() - sentAt)));

          const childAfter = this.processes.get(id);
          if (!childAfter || childAfter.killed) return;
          this.suppressPregenUntil.set(id, Date.now() + 3000);
          try {
            childAfter.stdin.write(`forceload remove ${ch.bx} ${ch.bz}\n`);
          } catch {
            return;
          }
          await new Promise((r) => setTimeout(r, 120));
        }

        const finalChild = this.processes.get(id);
        if (finalChild && !finalChild.killed) {
          this.suppressPregenUntil.set(id, Date.now() + 2500);
          try {
            finalChild.stdin.write('forceload remove all\n');
          } catch {
            // ignore
          }
        }
        fs.writeFileSync(markerFile, new Date().toISOString(), 'utf-8');
      } catch {
        // Best-effort silent pre-generation
      } finally {
        this.pregenActive.delete(id);
        this.pregenAnswers.delete(id);
      }
    })();
  }

  private startTpsPoller(id: string): void {
    this.stopTpsPoller(id);
    const poll = () => {
      const child = this.processes.get(id);
      const isBridge = this.bridgeActive.has(id);
      const cfg = store.get(id);
      const state = this.getOrInitState(id);
      if ((!child && !isBridge) || !cfg || state.status !== 'online') return;
      const tpsCmd = tickCommand(cfg.software, cfg.version);
      if (!tpsCmd) return;
      // Until the next round: a busy phone may take seconds to answer
      this.suppressTpsUntil.set(id, Date.now() + 7500);
      if (isBridge) {
        const bridgeUrl = process.env.MCSOA_IOS_JVM_BRIDGE;
        if (bridgeUrl) {
          void bridgeFetch(`${bridgeUrl}/command`, { serverId: id, command: tpsCmd }).catch(() => {});
        }
        return;
      }
      try {
        child!.stdin.write(`${tpsCmd}\n`);
      } catch {
        // ignore write failure
      }
      if (child?.pid) {
        void readProcessMemoryMb(child.pid).then((mb) => {
          if (mb !== null && this.getOrInitState(id).status === 'online') {
            this.updateState(id, { memoryUsedMb: mb });
          }
        });
      }
    };
    // Initial sample shortly after coming online, then every 8 seconds
    const initial = setTimeout(poll, 2500);
    const interval = setInterval(poll, 8000);
    this.tpsTimers.set(id, {
      unref: () => {},
      [Symbol.toPrimitive]: () => 0,
      _clear: () => {
        clearTimeout(initial);
        clearInterval(interval);
      },
    } as unknown as NodeJS.Timeout);
  }

  private stopTpsPoller(id: string): void {
    const timer = this.tpsTimers.get(id) as
      | (NodeJS.Timeout & { _clear?: () => void })
      | undefined;
    if (timer) {
      if (timer._clear) timer._clear();
      else clearInterval(timer);
      this.tpsTimers.delete(id);
    }
  }

  private assertFilesFree(id: string): void {
    const what = this.busyFiles.get(id);
    if (what) throw new Error(`Wait until the ${what} finishes`);
  }

  private async holdFiles<T>(id: string, what: string, fn: () => Promise<T>): Promise<T> {
    this.assertFilesFree(id);
    this.busyFiles.set(id, what);
    try {
      return await fn();
    } finally {
      this.busyFiles.delete(id);
    }
  }

  assertStopped(id: string, what: string): void {
    const { status } = this.getOrInitState(id);
    if (
      (status !== 'offline' && status !== 'crashed') ||
      this.processes.has(id) ||
      this.bridgeActive.has(id)
    ) {
      throw new Error(`Stop the server before the ${what}`);
    }
  }

  /** Runs `fn` while the server is stopped and cannot be started. */
  async withServerStopped<T>(id: string, what: string, fn: () => Promise<T>): Promise<T> {
    this.assertStopped(id, what);
    return this.holdFiles(id, what, fn);
  }

  /** Runs `fn` while the world on disk is complete: a running server saves it and pauses saving. */
  async withFrozenWorld<T>(id: string, fn: () => Promise<T>): Promise<T> {
    const { status } = this.getOrInitState(id);
    if (status !== 'online') return this.withServerStopped(id, 'backup', fn);
    return this.holdFiles(id, 'backup', async () => {
      this.writeCommand(id, 'save-off');
      try {
        const saved = this.waitForConsole(id, /Saved the (?:game|world)/i, 60_000);
        this.writeCommand(id, 'save-all flush');
        if (!(await saved)) throw new Error('The server did not finish saving the world in time');
        return await fn();
      } finally {
        this.writeCommand(id, 'save-on');
      }
    });
  }

  private waitForConsole(id: string, pattern: RegExp, timeoutMs: number): Promise<boolean> {
    return new Promise((resolve) => {
      const finish = (found: boolean) => {
        clearTimeout(timer);
        off();
        resolve(found);
      };
      const timer = setTimeout(() => finish(false), timeoutMs);
      const off = this.onEvent((event) => {
        if (!('serverId' in event) || event.serverId !== id) return;
        if (event.type === 'server:console' && pattern.test(event.line.text)) finish(true);
        if (event.type === 'server:status' && event.state.status !== 'online') finish(false);
      });
    });
  }

  /** Asks the server whether nobody is playing. False also when it does not answer clearly. */
  async confirmEmpty(id: string): Promise<boolean> {
    const empty = this.waitForConsole(id, /There are (?:currently )?0\b/i, 15_000);
    const occupied = this.waitForConsole(id, /There are (?:currently )?[1-9]/i, 15_000);
    if (!this.writeCommand(id, 'list')) return false;
    return Promise.race([empty, occupied.then(() => false)]);
  }

  private updateState(id: string, patch: Partial<ServerRuntimeState>): void {
    if (patch.status === 'offline' || patch.status === 'crashed') this.heaps.delete(id);
    const current = this.getOrInitState(id);
    const next: ServerRuntimeState = { ...current, ...patch };
    this.states.set(id, next);
    this.emit({ type: 'server:status', serverId: id, state: next });
  }

  private appendConsole(
    id: string,
    stream: ConsoleLine['stream'],
    raw: string
  ): void {
    let buf = this.consoles.get(id);
    if (!buf) {
      buf = [];
      this.consoles.set(id, buf);
    }
    const line: ConsoleLine = {
      id: this.lineSeq++,
      timestamp: new Date().toISOString(),
      stream,
      text: cleanConsoleLine(raw),
    };
    const parts = consoleParts(raw);
    if (parts) line.parts = parts;
    buf.push(line);
    if (buf.length > MAX_CONSOLE_LINES) {
      buf.splice(0, buf.length - MAX_CONSOLE_LINES);
    }
    this.emit({ type: 'server:console', serverId: id, line });
  }

  getConsoleHistory(id: string): ConsoleLine[] {
    return this.consoles.get(id) ?? [];
  }

  clearConsole(id: string): void {
    this.consoles.set(id, []);
    this.emit({ type: 'server:console_history', serverId: id, lines: [] });
  }

  getServerView(cfg: ServerConfig): ServerView {
    const state = this.getOrInitState(cfg.id);
    const ip = detectLanIp();
    const lanAddress = cfg.port === 25565 ? ip : `${ip}:${cfg.port}`;
    const tunnel = relayClient.getRuntime(cfg.id);
    const address =
      tunnel.status === 'connected' && tunnel.publicDomain
        ? tunnel.publicDomain
        : lanAddress;
    // These prove ownership of the public subdomain, so they never leave the backend
    const { tunnelToken: _token, tunnelKey: _key, ...publicCfg } = cfg;
    return {
      ...publicCfg,
      ...state,
      memoryMb: this.heaps.get(cfg.id) ?? this.heapFor(cfg),
      eulaAccepted: cfg.eulaAccepted ?? isEulaAccepted(getServerDir(cfg.id)),
      address,
      lanAddress,
      publicDomain: tunnel.publicDomain,
      bedrockPort: tunnel.bedrockPort,
      lobbyOn: isLobbyOn(cfg),
      lobbySupported: canUseLobby(cfg),
      tunnelStatus: tunnel.status,
      tunnelError: tunnel.error,
    };
  }

  private heapFor(cfg: ServerConfig): number {
    const others = [...this.heaps].filter(([id]) => id !== cfg.id).map(([, heap]) => heap);
    return heapForStart(describeDevice(), cfg.memoryAuto ? null : cfg.memoryMb, others);
  }

  listServerViews(): ServerView[] {
    return store.list().map((cfg) => this.getServerView(cfg));
  }

  getServerViewById(id: string): ServerView | undefined {
    const cfg = store.get(id);
    if (!cfg) return undefined;
    return this.getServerView(cfg);
  }

  async createServer(input: {
    name: string;
    software: SoftwareId;
    version: string;
    /** Left out: as much as the device can spare. */
    memoryMb?: number;
    port?: number;
    bedrockCrossplay?: boolean;
    cracked?: boolean;
    installNow?: boolean;
  }): Promise<ServerView> {
    const id = store.generateId(input.name);
    const port = input.port || store.nextFreePort();
    const memoryMb = Math.max(512, input.memoryMb || maxHeapMb(describeDevice()));
    const bedrockCrossplay = Boolean(input.bedrockCrossplay);
    const software: SoftwareId = bedrockCrossplay ? 'paper' : input.software;

    const cfg: ServerConfig = {
      id,
      name: input.name.trim(),
      port,
      software,
      version: input.version,
      jarFile: null,
      memoryMb,
      memoryAuto: !input.memoryMb,
      jvmArgs: AIKAR_FLAGS,
      requiredJava: inferRequiredJavaForMcVersion(input.version),
      autoUpdate: 'ask',
      eulaAccepted: false,
      bedrockCrossplay,
      boost: supportsBoost(software),
      createdAt: new Date().toISOString(),
    };

    store.create(cfg);
    const dir = getServerDir(id);
    writeEulaFile(dir, false);
    const { viewDistance, simulationDistance } = computeOptimalDistances(software);
    const weak = isWeakPhone(describeDevice());
    // Paper ends a server that hangs for a minute, which new terrain can cause on an old phone.
    // It fills in the rest of the file itself.
    if (weak && software === 'paper') {
      fs.writeFileSync(path.join(dir, 'spigot.yml'), 'settings:\n  timeout-time: 300\n');
    }
    writeServerProperties(
      dir,
      {
        'server-port': String(port),
        'online-mode': input.cracked ? 'false' : 'true',
        'sync-chunk-writes': 'false',
        'network-compression-threshold': '512',
        'view-distance': String(viewDistance),
        'simulation-distance': String(simulationDistance),
        // The same pause for the other server software, in milliseconds
        ...(weak && { 'max-players': '5', 'max-tick-time': '300000' }),
      },
      port,
      cfg.name
    );

    const view = this.getServerView(cfg);
    this.emit({ type: 'server:updated', server: view });

    if (input.installNow !== false) {
      void this.installSoftware(id, cfg.software, cfg.version)
        .then(async () => {
          if (bedrockCrossplay) {
            await this.installBedrockCrossplayPlugins(id);
          }
        })
        .catch((err) => {
          console.error(`[serverManager] Initial install failed for ${id}:`, err);
        });
    }

    return this.getServerView(store.get(id)!);
  }

  acceptEula(id: string): ServerView {
    const cfg = store.get(id);
    if (!cfg) throw new Error(`Server "${id}" not found`);
    writeEulaFile(getServerDir(id), true);
    store.update(id, { eulaAccepted: true });
    this.refreshServer(id);
    return this.getServerView(store.get(id)!);
  }

  private async downloadGeyserPlugin(project: 'geyser' | 'floodgate', dest: string) {
    const build = `https://download.geysermc.org/v2/projects/${project}/versions/latest/builds/latest`;
    const res = await fetch(build, { headers: { 'User-Agent': USER_AGENT } });
    if (!res.ok) throw new Error(`HTTP ${res.status} looking up ${project}`);
    const info = (await res.json()) as { downloads?: { spigot?: { sha256?: string } } };
    await downloadFile(`${build}/downloads/spigot`, dest, {
      checksum: pickChecksum({ sha256: info.downloads?.spigot?.sha256 }),
    });
  }

  async installBedrockCrossplayPlugins(id: string): Promise<void> {
    const cfg = store.get(id);
    if (!cfg) return;
    const pluginsDir = path.join(getServerDir(id), 'plugins');
    fs.mkdirSync(pluginsDir, { recursive: true });

    this.updateState(id, {
      status: 'installing',
      installProgress: {
        stage: 'plugins',
        percent: 20,
        message: 'Installing GeyserMC (Bedrock Crossplay)...',
      },
    });
    this.appendConsole(
      id,
      'system',
      'Installing Bedrock Crossplay plugins (GeyserMC + Floodgate + ViaVersion)...'
    );

    try {
      await this.downloadGeyserPlugin(
        'geyser',
        path.join(pluginsDir, 'Geyser-Spigot.jar')
      );

      this.updateState(id, {
        installProgress: {
          stage: 'plugins',
          percent: 55,
          message: 'Installing Floodgate (Bedrock auth)...',
        },
      });
      await this.downloadGeyserPlugin(
        'floodgate',
        path.join(pluginsDir, 'Floodgate-Spigot.jar')
      );

      this.updateState(id, {
        installProgress: {
          stage: 'plugins',
          percent: 80,
          message: 'Installing ViaVersion...',
        },
      });
      const vvRes = await fetch(
        'https://api.modrinth.com/v2/project/P1OZGk5p/version?loaders=%5B%22paper%22%5D',
        { headers: { 'User-Agent': USER_AGENT } }
      );
      if (vvRes.ok) {
        const versions = (await vvRes.json()) as Array<{
          files: Array<{
            url: string;
            filename: string;
            primary: boolean;
            hashes?: { sha512?: string };
          }>;
        }>;
        const file =
          versions[0]?.files.find((f) => f.primary) ?? versions[0]?.files[0];
        if (file?.url) {
          await downloadFile(file.url, path.join(pluginsDir, path.basename(file.filename)), {
            checksum: pickChecksum(file.hashes),
          });
        }
      }

      this.appendConsole(
        id,
        'system',
        'Bedrock Crossplay ready! Installed Geyser-Spigot, Floodgate-Spigot, and ViaVersion.'
      );
      this.updateState(id, {
        status: 'offline',
        installProgress: null,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.appendConsole(id, 'stderr', `Bedrock plugin install warning: ${msg}`);
      this.updateState(id, {
        status: 'offline',
        installProgress: null,
      });
    }
  }

  async installSoftware(
    id: string,
    software: SoftwareId,
    version: string,
    options?: { reinstall?: boolean }
  ): Promise<ServerView> {
    const cfg = store.get(id);
    if (!cfg) throw new Error(`Server "${id}" not found`);
    this.assertFilesFree(id);

    const state = this.getOrInitState(id);
    if (
      state.status === 'starting' ||
      state.status === 'online' ||
      state.status === 'stopping'
    ) {
      throw new Error('Stop the server before changing software or version');
    }

    const dir = getServerDir(id);
    this.updateState(id, {
      status: 'installing',
      lastError: null,
      crashDiagnosis: null,
      installProgress: {
        stage: 'software',
        percent: 2,
        message: options?.reinstall
          ? `Cleaning old world & files for ${software} ${version}...`
          : `Preparing ${software} ${version}...`,
      },
    });
    this.appendConsole(
      id,
      'system',
      options?.reinstall
        ? `Clean reinstalling ${software} ${version} (resetting world & server files)...`
        : `Installing ${software} ${version}...`
    );

    try {
      if (options?.reinstall && fs.existsSync(dir)) {
        // Clean wipe of worlds, mods, plugins, configs, libraries, old jars — keep server.properties & eula.txt
        for (const entry of fs.readdirSync(dir)) {
          if (entry === 'server.properties' || entry === 'eula.txt') continue;
          fs.rmSync(path.join(dir, entry), { recursive: true, force: true });
        }
        ensureEulaAccepted(dir);
      }

      const { jarFile, requiredJava, build } = await downloadServerSoftware(
        software,
        version,
        dir,
        (percent, message) => {
          this.updateState(id, {
            installProgress: { stage: 'software', percent, message },
          });
        }
      );

      const updated = store.update(id, {
        software,
        version,
        jarFile,
        requiredJava,
        build,
      })!;
      // Only now is the old version no longer needed
      for (const entry of fs.readdirSync(dir)) {
        if (entry !== jarFile && /^(vanilla|paper|fabric|forge)-.+\.jar$/i.test(entry)) {
          fs.rmSync(path.join(dir, entry), { force: true });
        }
      }

      this.updateState(id, {
        status: 'offline',
        installProgress: null,
        lastError: null,
        availableBuild: null,
      });
      this.appendConsole(
        id,
        'system',
        `Successfully installed ${software} ${version} (${jarFile}, requires Java ${requiredJava}).`
      );

      const view = this.getServerView(updated);
      this.emit({ type: 'server:updated', server: view });
      return view;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.updateState(id, {
        status: 'offline',
        installProgress: null,
        lastError: msg,
      });
      this.appendConsole(id, 'stderr', `Installation failed: ${msg}`);
      throw err;
    }
  }

  setAvailableBuild(id: string, latest: string | null): void {
    const cfg = store.get(id);
    if (!cfg) return;
    const availableBuild = latest && latest !== cfg.build ? latest : null;
    if (this.getOrInitState(id).availableBuild !== availableBuild) {
      this.updateState(id, { availableBuild });
    }
  }

  /** Installs a newer build for the same Minecraft version. A failure never blocks the start. */
  private async updateBeforeStart(cfg: ServerConfig): Promise<void> {
    const { id, software, version } = cfg;
    this.updateState(id, {
      status: 'installing',
      installProgress: { stage: 'software', percent: 1, message: 'Checking for updates...' },
    });
    try {
      const latest = await Promise.race([
        getLatestBuild(software, version),
        new Promise<null>((r) => setTimeout(() => r(null), 8000).unref()),
      ]);
      if (latest && latest !== cfg.build) {
        await this.installSoftware(id, software, version);
      }
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      this.appendConsole(id, 'system', `Update skipped, starting the installed build. ${reason}`);
    }
    this.updateState(id, { status: 'offline', installProgress: null, lastError: null });
  }

  /** The server starts without the mods when they cannot be fetched. */
  private async prepareBoost(cfg: ServerConfig): Promise<void> {
    if (!hasBoostWork(cfg)) return;
    const { id } = cfg;
    this.updateState(id, {
      status: 'installing',
      installProgress: { stage: 'plugins', percent: 50, message: 'Checking speed-up mods...' },
    });
    try {
      const message = await applyBoost(cfg);
      if (message) this.appendConsole(id, 'system', message);
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      this.appendConsole(id, 'system', `Speed-up mods were not changed this time. ${reason}`);
    }
    this.updateState(id, { status: 'offline', installProgress: null });
  }

  async startServer(id: string): Promise<ServerView> {
    const cfg = store.get(id);
    if (!cfg) throw new Error(`Server "${id}" not found`);
    this.assertFilesFree(id);

    const state = this.getOrInitState(id);
    if (
      state.status === 'starting' ||
      state.status === 'online' ||
      state.status === 'installing'
    ) {
      return this.getServerView(cfg);
    }
    if (this.processes.has(id) || this.bridgeActive.has(id)) {
      throw new Error('The previous server process is still shutting down');
    }

    const dir = getServerDir(id);

    // Ensure JAR or Forge @args file exists
    const jarTarget = cfg.jarFile?.startsWith('@')
      ? cfg.jarFile.slice(1)
      : cfg.jarFile;
    // The program of Pumpkin is not in the folder of the server and is checked when it starts
    const inFolder = cfg.software !== 'pumpkin';
    if (!jarTarget || (inFolder && !fs.existsSync(path.join(dir, jarTarget)))) {
      await this.installSoftware(id, cfg.software, cfg.version);
    } else if (cfg.autoUpdate === 'auto') {
      await this.updateBeforeStart(cfg);
    }

    await this.prepareBoost(store.get(id)!);

    const freshCfg = store.get(id)!;
    if (!freshCfg.jarFile) {
      throw new Error('Server JAR is missing after installation');
    }

    ensureEulaAccepted(dir);
    if (freshCfg.bedrockCrossplay) {
      const geyserCfg = path.join(dir, 'plugins', 'Geyser-Spigot', 'config.yml');
      if (fs.existsSync(geyserCfg)) {
        try {
          let raw = fs.readFileSync(geyserCfg, 'utf-8');
          let changed = false;

          // Use NetherNet on port 19132 (TCP signaling + UDP WebRTC on same port)
          if (/^\s*transport:\s*(?:raknet|both)\b/m.test(raw)) {
            raw = raw.replace(/^(\s*transport:\s*)(?:raknet|both)\b/m, '$1nethernet');
            changed = true;
          }
          if (/^\s*webrtc-port:\s*\d+/m.test(raw) && !/^\s*webrtc-port:\s*0\b/m.test(raw)) {
            raw = raw.replace(/^(\s*webrtc-port:\s*)\d+/m, '$10');
            changed = true;
          }
          // Use hybrid signaling (builtin for LAN + NXS for internet over UDP 19132)
          if (/^\s*mode:\s*builtin\b/m.test(raw)) {
            raw = raw.replace(/^(\s*mode:\s*)builtin\b/m, '$1hybrid');
            changed = true;
          }
          // Enable Floodgate auth so Bedrock players do not need a Java account
          if (/^\s*auth-type:\s*online\b/m.test(raw)) {
            raw = raw.replace(/^(\s*auth-type:\s*)online\b/m, '$1floodgate');
            changed = true;
          }
          // Advertise public tunnel domain for WebRTC ICE candidates when tunnel is active
          const tunnel = relayClient.getRuntime(id);
          if (tunnel.status === 'connected' && tunnel.publicDomain) {
            const bPort = tunnel.bedrockPort ?? 19132;
            const advLine = `    advertise-addresses: ["${tunnel.publicDomain}:${bPort}"]`;
            if (/^\s*advertise-addresses:.*$/m.test(raw)) {
              const nextRaw = raw.replace(/^\s*advertise-addresses:.*$/m, advLine);
              if (nextRaw !== raw) {
                raw = nextRaw;
                changed = true;
              }
            }
          }

          if (changed) {
            fs.writeFileSync(geyserCfg, raw, 'utf-8');
            this.appendConsole(
              id,
              'system',
              'Updated GeyserMC config.yml (NetherNet TCP+UDP 19132, Floodgate auth, advertise-addresses).'
            );
          }
        } catch {
          // ignore
        }
      }
    }
    const props = readServerProperties(dir, freshCfg.port, freshCfg.name);
    if (!fs.existsSync(path.join(dir, 'server.properties'))) {
      writeServerProperties(
        dir,
        { 'server-port': String(freshCfg.port) },
        freshCfg.port,
        freshCfg.name
      );
    }

    this.updateState(id, {
      status: 'starting',
      lastError: null,
      crashDiagnosis: null,
      playersOnline: 0,
      playersMax: Number(props['max-players'] ?? '20') || 20,
      playerNames: [],
      installProgress: {
        stage: 'java',
        percent: 5,
        message: freshCfg.requiredJava
          ? `Checking Java ${freshCfg.requiredJava} runtime...`
          : 'Starting the server...',
      },
    });

    if (freshCfg.software === 'pumpkin') return this.startPumpkin(freshCfg, dir);

    let javaRes;
    try {
      javaRes = await ensureJavaRuntime(freshCfg.requiredJava, (percent, message) => {
        this.updateState(id, {
          installProgress: { stage: 'java', percent, message },
        });
        if (percent === 5 || percent === 90 || percent === 100) {
          this.appendConsole(id, 'system', message);
        }
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.updateState(id, {
        status: 'crashed',
        installProgress: null,
        lastError: msg,
      });
      this.appendConsole(id, 'stderr', `Java setup failed: ${msg}`);
      throw err;
    }

    const extraArgs = freshCfg.jvmArgs
      .split(/\s+/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (!extraArgs.some((a) => a.startsWith('-Djava.net.preferIPv4Stack='))) {
      extraArgs.push('-Djava.net.preferIPv4Stack=true');
    }
    // Otherwise Windows garbles accented letters, both in the console and in commands like /say
    for (const stream of ['stdin', 'stdout', 'stderr']) {
      extraArgs.push(`-D${stream}.encoding=UTF-8`);
    }

    const heapMb = this.heapFor(freshCfg);
    if (!freshCfg.memoryAuto && heapMb < freshCfg.memoryMb) {
      this.appendConsole(
        id,
        'system',
        `Using ${heapMb} MB instead of ${freshCfg.memoryMb} MB, so that the device keeps enough memory to run smoothly.`
      );
    }
    const xms = Math.min(512, Math.max(256, Math.floor(heapMb / 4)));
    const args = freshCfg.jarFile.startsWith('@')
      ? [
          `-Xms${xms}M`,
          `-Xmx${heapMb}M`,
          ...extraArgs,
          freshCfg.jarFile,
          'nogui',
        ]
      : [
          `-Xms${xms}M`,
          `-Xmx${heapMb}M`,
          ...extraArgs,
          '-jar',
          freshCfg.jarFile,
          'nogui',
        ];

    this.appendConsole(
      id,
      'system',
      `Starting ${freshCfg.name} (${freshCfg.software} ${freshCfg.version}) with Java ${javaRes.majorVersion} (${javaRes.source}) — ${heapMb} MB RAM`
    );

    this.heaps.set(id, heapMb);
    const iosBridge = process.env.MCSOA_IOS_JVM_BRIDGE;
    if (iosBridge) {
      return this.startViaIosJvmBridge(id, freshCfg, dir, args, javaRes, iosBridge);
    }

    const child = spawn(javaRes.javaPath, args, {
      cwd: dir,
      stdio: ['pipe', 'pipe', 'pipe'],
    });

    this.attachProcess(id, child, dir);
    this.updateState(id, {
      status: 'starting',
      pid: child.pid ?? null,
      startedAt: Date.now(),
      javaPath: javaRes.javaPath,
      javaVersion: javaRes.majorVersion,
      installProgress: null,
    });

    return this.getServerView(freshCfg);
  }

  private async startPumpkin(cfg: ServerConfig, dir: string): Promise<ServerView> {
    let program: string;
    try {
      const found = await pumpkinProgram(cfg);
      program = found.program;
      writePumpkinConfig(cfg, dir);
      if (cfg.build !== found.build) store.update(cfg.id, { build: found.build });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.updateState(cfg.id, { status: 'crashed', installProgress: null, lastError: msg });
      this.appendConsole(cfg.id, 'stderr', msg);
      throw err;
    }
    this.appendConsole(cfg.id, 'system', `Starting ${cfg.name} (Pumpkin ${cfg.version})`);
    const child = spawn(program, [], {
      cwd: dir,
      // Its own count misses the cores that a hot phone has switched off right now
      env: { ...process.env, PUMPKIN_CPUS: String(cpus().length || 4) },
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    this.attachProcess(cfg.id, child, dir);
    this.updateState(cfg.id, {
      status: 'starting',
      pid: child.pid ?? null,
      startedAt: Date.now(),
      javaPath: null,
      javaVersion: null,
      installProgress: null,
    });
    return this.getServerView(cfg);
  }

  /** Tracks a server process: its output, its failure to start and its end. */
  private attachProcess(id: string, child: ChildProcessWithoutNullStreams, dir: string): void {
    this.processes.set(id, child);

    const handleChunk = (stream: 'stdout' | 'stderr') => {
      let partial = '';
      return (chunk: Buffer) => {
        partial += chunk.toString('utf-8');
        const lines = partial.split(/\r?\n/);
        partial = lines.pop() ?? '';
        for (const raw of lines) {
          const line = cleanConsoleLine(raw);
          if (!line) continue;
          const suppressed = this.parseServerLine(id, line);
          if (!suppressed) {
            this.appendConsole(id, stream, raw);
          }
        }
      };
    };

    child.stdout.on('data', handleChunk('stdout'));
    child.stderr.on('data', handleChunk('stderr'));
    // A command can meet a server that is just ending. Without this, MCSOA would end with it.
    child.stdin.on('error', () => {});

    child.on('error', (err) => {
      if (child.pid !== undefined) return; // It runs; the exit handler covers its end
      this.processes.delete(id);
      this.appendConsole(id, 'stderr', `Process error: ${err.message}`);
      this.updateState(id, {
        status: 'crashed',
        pid: null,
        startedAt: null,
        playersOnline: 0,
        playerNames: [],
        lastError: err.message,
      });
    });

    child.on('exit', (code, signal) => {
      this.stopTpsPoller(id);
      this.processes.delete(id);
      const curr = this.getOrInitState(id);
      const wasStopping = curr.status === 'stopping';
      const wasOnline = curr.status === 'online';
      const diagnosis = wasStopping
        ? null
        : analyzeCrash(this.getConsoleHistory(id), dir);
      const cleanExit = wasStopping || (code === 0 && !diagnosis);
      this.appendConsole(
        id,
        cleanExit ? 'system' : 'stderr',
        `Server process exited (code=${code ?? 'null'}, signal=${signal ?? 'none'}).`
      );
      this.updateState(id, {
        status: cleanExit ? 'offline' : 'crashed',
        pid: null,
        startedAt: null,
        playersOnline: 0,
        playerNames: [],
        tps: null,
        mspt: null,
        memoryUsedMb: null,
        crashDiagnosis: cleanExit ? null : diagnosis,
        lastError: cleanExit
          ? null
          : diagnosis?.title ??
            `Server exited unexpectedly with code ${code ?? signal}`,
      });
      if (!cleanExit && wasOnline) this.scheduleCrashRestart(id);
    });
  }

  /**
   * Only for servers that were already running: one that fails to start has a problem that a
   * restart does not solve. A server that keeps crashing is left stopped after a few attempts.
   */
  private scheduleCrashRestart(id: string): void {
    if (!store.get(id)?.autoRestart) return;
    const now = Date.now();
    const recent = (this.crashRestarts.get(id) ?? []).filter((t) => now - t < RESTART_WINDOW_MS);
    if (recent.length >= MAX_RESTARTS) {
      this.appendConsole(
        id,
        'stderr',
        `Not restarting: the server crashed ${recent.length + 1} times in a short while.`
      );
      return;
    }
    this.crashRestarts.set(id, [...recent, now]);
    this.appendConsole(id, 'system', `Restarting in ${RESTART_DELAY_MS / 1000} seconds...`);
    setTimeout(() => {
      // Starting, stopping, deleting it or switching the option off in the meantime cancels this
      if (!store.get(id)?.autoRestart || this.getOrInitState(id).status !== 'crashed') return;
      this.startServer(id).catch((err) => {
        const reason = err instanceof Error ? err.message : String(err);
        this.appendConsole(id, 'stderr', `Automatic restart failed: ${reason}`);
      });
    }, RESTART_DELAY_MS);
  }

  /** Writes a message from the panel itself to the console of a server. */
  notify(id: string, text: string, isError = false): void {
    this.appendConsole(id, isError ? 'stderr' : 'system', text);
  }

  private parseServerLine(id: string, rawLine: string): boolean {
    const line = store.get(id)?.software === 'pumpkin' ? pumpkinLine(rawLine) : rawLine;
    const state = this.getOrInitState(id);
    const inTpsWindow = (this.suppressTpsUntil.get(id) ?? 0) > Date.now();

    // Parse Paper TPS output: "TPS from last 1m, 5m, 15m: *20.0, *20.0, *20.0"
    const paperTps = line.match(/TPS from last[^:]*:\s*\*?(\d+(?:[.,]\d+)?)/i);
    if (paperTps) {
      const val = Number(paperTps[1].replace(',', '.'));
      if (!Number.isNaN(val)) {
        this.recordTps(id, val, null); // This command does not tell the tick time
      }
      return inTpsWindow;
    }

    // Parse Paper/Spigot MSPT or Vanilla /tick query: "Average time per tick: 4.2ms"
    // (the decimal separator follows the language of the computer)
    const msptMatch = line.match(/Average time per tick:\s*(\d+(?:[.,]\d+)?)\s*ms/i);
    if (msptMatch) {
      const mspt = Number(msptMatch[1].replace(',', '.'));
      if (!Number.isNaN(mspt) && mspt > 0) {
        const tps = mspt <= 50 ? 20.0 : 1000 / mspt;
        this.recordTps(id, tps, mspt);
      }
      return inTpsWindow;
    }

    // Suppress extra lines from /tick query during our silent probe
    if (
      inTpsWindow &&
      /(?:The game is running normally|Target tick rate|Percentiles: P50|Current Memory Usage)/i.test(
        line
      )
    ) {
      return true;
    }

    // Suppress silent spawn chunk pre-generation (forceload) messages
    if (
      (this.suppressPregenUntil.get(id) ?? 0) > Date.now() &&
      /(?:force load|forceload|Marked \d+ chunk|Unmarked \d+ chunk|No force loaded chunks|Chunk \[)/i.test(
        line
      )
    ) {
      if (/marked/i.test(line)) this.pregenAnswers.get(id)?.();
      return true;
    }

    // Detect overload warning -> estimate TPS drop immediately
    const behindMatch = line.match(/Running (\d+)ms or (\d+) ticks behind/i);
    if (behindMatch) {
      const msBehind = Number(behindMatch[1]);
      const estTps = Math.max(1, Math.min(19.5, 20 - msBehind / 500));
      this.recordTps(id, estTps, 50 + msBehind / 20);
    }

    // Detect server ready: "Done (12.345s)! For help, type "help""
    if (state.status === 'starting' && /Done \([\d.]+s\)!|Started server; took \d/i.test(line)) {
      this.updateState(id, { status: 'online', tps: 20.0 });
      this.startTpsPoller(id);
      this.scheduleFirstStartSpawnPregen(id);
      return false;
    }

    // Detect stopping
    if (state.status === 'online' && /Stopping the server/i.test(line)) {
      this.stopTpsPoller(id);
      this.updateState(id, { status: 'stopping' });
      return false;
    }

    // Player join: ": PlayerName joined the game"
    const joinMatch = line.match(/:\s+([A-Za-z0-9_]{1,32}) joined the game/);
    if (joinMatch) {
      const name = joinMatch[1];
      if (!state.playerNames.includes(name)) {
        const nextNames = [...state.playerNames, name];
        this.updateState(id, {
          playerNames: nextNames,
          playersOnline: nextNames.length,
        });
      }
      return false;
    }

    // Player leave: ": PlayerName left the game"
    const leaveMatch = line.match(/:\s+([A-Za-z0-9_]{1,32}) left the game/);
    if (leaveMatch) {
      const name = leaveMatch[1];
      if (state.playerNames.includes(name)) {
        const nextNames = state.playerNames.filter((n) => n !== name);
        this.updateState(id, {
          playerNames: nextNames,
          playersOnline: nextNames.length,
        });
      }
    }

    return false;
  }

  private async startViaIosJvmBridge(
    id: string,
    cfg: ServerConfig,
    dir: string,
    args: string[],
    javaRes: { javaPath: string; majorVersion: number },
    bridgeUrl: string
  ): Promise<ServerView> {
    const startResp = await bridgeFetch(`${bridgeUrl}/start`, {
        serverId: id,
        cwd: dir,
        args,
        requiredJava: cfg.requiredJava,
      });

    const startData = (await startResp.json().catch(() => ({}))) as {
      ok?: boolean;
      error?: string;
      javaVersion?: number;
      javaPath?: string;
    };

    if (!startResp.ok || !startData.ok) {
      const msg = startData.error ?? `iOS JVM Bridge failed (HTTP ${startResp.status})`;
      this.appendConsole(id, 'stderr', msg);
      this.updateState(id, {
        status: 'crashed',
        installProgress: null,
        lastError: msg,
      });
      throw new Error(msg);
    }

    this.bridgeActive.add(id);
    this.updateState(id, {
      status: 'starting',
      pid: process.pid,
      startedAt: Date.now(),
      javaPath: startData.javaPath ?? javaRes.javaPath,
      javaVersion: startData.javaVersion ?? javaRes.majorVersion,
      installProgress: null,
    });

    let lastSeq = 0;
    const pollBridge = async () => {
      try {
        const resp = await bridgeFetch(`${bridgeUrl}/logs?since=${lastSeq}`);
        if (!resp.ok) return;
        const data = (await resp.json()) as {
          lines?: Array<{ seq: number; stream: 'stdout' | 'stderr'; text: string }>;
          running?: boolean;
          exitCode?: number | null;
        };
        for (const item of data.lines ?? []) {
          if (item.seq > lastSeq) lastSeq = item.seq;
          const line = cleanConsoleLine(item.text);
          const suppressed = this.parseServerLine(id, line);
          if (!suppressed) {
            this.appendConsole(id, item.stream === 'stderr' ? 'stderr' : 'stdout', item.text);
          }
        }
        if (data.running === false) {
          this.stopBridgePoller(id);
          this.stopTpsPoller(id);
          this.bridgeActive.delete(id);
          const curr = this.getOrInitState(id);
          const wasStopping = curr.status === 'stopping';
          const wasOnline = curr.status === 'online';
          const code = data.exitCode ?? 0;
          const diagnosis = wasStopping
            ? null
            : analyzeCrash(this.getConsoleHistory(id), dir);
          const cleanExit = wasStopping || (code === 0 && !diagnosis);
          this.appendConsole(
            id,
            cleanExit ? 'system' : 'stderr',
            `iOS JVM exited (code=${code}).`
          );
          this.updateState(id, {
            status: cleanExit ? 'offline' : 'crashed',
            pid: null,
            startedAt: null,
            playersOnline: 0,
            playerNames: [],
            tps: null,
            mspt: null,
            crashDiagnosis: cleanExit ? null : diagnosis,
            lastError: cleanExit
              ? null
              : diagnosis?.title ?? `Server exited unexpectedly with code ${code}`,
          });
          if (!cleanExit && wasOnline) this.scheduleCrashRestart(id);
        }
      } catch {
        // Transient loopback hiccup — retry on next tick
      }
    };

    const timer = setInterval(() => {
      void pollBridge();
    }, 250);
    this.bridgePollers.set(id, timer);

    return this.getServerView(cfg);
  }

  private stopBridgePoller(id: string): void {
    const t = this.bridgePollers.get(id);
    if (t) {
      clearInterval(t);
      this.bridgePollers.delete(id);
    }
  }

  async stopServer(id: string): Promise<void> {
    if (this.bridgeActive.has(id)) {
      const bridgeUrl = process.env.MCSOA_IOS_JVM_BRIDGE;
      this.updateState(id, { status: 'stopping' });
      this.appendConsole(id, 'system', 'Sending stop command to iOS JVM...');
      if (bridgeUrl) {
        await bridgeFetch(`${bridgeUrl}/stop`, { serverId: id }).catch(() => {});
      }
      const deadline = Date.now() + 20_000;
      while (this.bridgeActive.has(id) && Date.now() < deadline) {
        await new Promise((r) => setTimeout(r, 300));
      }
      return;
    }

    const child = this.processes.get(id);
    if (!child) {
      this.updateState(id, { status: 'offline', pid: null, startedAt: null });
      return;
    }

    this.updateState(id, { status: 'stopping' });
    this.appendConsole(id, 'system', 'Sending stop command...');

    try {
      child.stdin.write('stop\n');
    } catch {
      child.kill('SIGTERM');
    }

    // Resolve only after the process is really gone: a second one must never open the same world
    if (await this.waitForExit(child, 30_000)) return;
    this.appendConsole(id, 'stderr', 'Server did not stop within 30s, sending SIGTERM...');
    child.kill('SIGTERM');
    if (await this.waitForExit(child, 5_000)) return;
    child.kill('SIGKILL');
    await this.waitForExit(child, 10_000);
  }

  private waitForExit(
    child: ChildProcessWithoutNullStreams,
    timeoutMs: number
  ): Promise<boolean> {
    if (child.exitCode !== null || child.signalCode !== null) return Promise.resolve(true);
    return new Promise((resolve) => {
      const onExit = () => {
        clearTimeout(timer);
        resolve(true);
      };
      const timer = setTimeout(() => {
        child.off('exit', onExit);
        resolve(false);
      }, timeoutMs);
      child.once('exit', onExit);
    });
  }

  async restartServer(id: string): Promise<ServerView> {
    if (this.processes.has(id) || this.bridgeActive.has(id)) {
      await this.stopServer(id);
    }
    return this.startServer(id);
  }

  /** Passes a command to the server without echoing it to the console. */
  private writeCommand(id: string, command: string): boolean {
    if (this.bridgeActive.has(id)) {
      const bridgeUrl = process.env.MCSOA_IOS_JVM_BRIDGE;
      if (!bridgeUrl) return false;
      void bridgeFetch(`${bridgeUrl}/command`, { serverId: id, command }).catch(() => {});
      return true;
    }
    const child = this.processes.get(id);
    if (!child?.stdin.writable) return false;
    child.stdin.write(`${command}\n`);
    return true;
  }

  sendCommand(id: string, command: string): boolean {
    const trimmed = command.trim();
    if (!trimmed || !(this.processes.has(id) || this.bridgeActive.has(id))) return false;
    // Somebody wants to see this answer
    if (/^\/?(?:tps|mspt|tick)\b/i.test(trimmed)) this.suppressTpsUntil.delete(id);
    this.appendConsole(id, 'system', `> ${trimmed}`);
    return this.writeCommand(id, trimmed);
  }

  async deleteServer(id: string): Promise<boolean> {
    this.assertFilesFree(id);
    if (this.processes.has(id) || this.bridgeActive.has(id)) {
      await this.stopServer(id);
      if (this.processes.has(id)) throw new Error('The server process could not be stopped');
    }
    relayClient.releaseSubdomain(id);
    relayClient.disconnect(id);
    this.stopBridgePoller(id);
    this.states.delete(id);
    this.consoles.delete(id);
    const deleted = store.delete(id);
    if (deleted) {
      this.emit({ type: 'server:deleted', serverId: id });
    }
    return deleted;
  }

  setInstallProgress(
    id: string,
    progress: { stage: string; percent: number; message: string } | null
  ): void {
    if (!store.has(id)) return;
    if (progress) {
      this.updateState(id, {
        status: 'installing',
        installProgress: progress,
      });
    } else {
      const curr = this.getOrInitState(id);
      this.updateState(id, {
        status: curr.status === 'installing' ? 'offline' : curr.status,
        installProgress: null,
      });
    }
  }

  refreshServer(id: string): void {
    const cfg = store.get(id);
    if (!cfg) return;
    const props = readServerProperties(getServerDir(id), cfg.port, cfg.name);
    const state = this.getOrInitState(id);
    state.playersMax = Number(props['max-players'] ?? '20') || 20;
    this.emit({ type: 'server:updated', server: this.getServerView(cfg) });
  }

  async stopAll(): Promise<void> {
    const ids = Array.from(
      new Set([...this.processes.keys(), ...this.bridgeActive.values()])
    );
    await Promise.all(ids.map((id) => this.stopServer(id)));
  }
}

export const serverManager = new ServerManager();
