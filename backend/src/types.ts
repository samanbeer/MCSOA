export type SoftwareId = 'vanilla' | 'paper' | 'fabric' | 'forge' | 'neoforge' | 'pumpkin';

export type ServerStatus =
  | 'offline'
  | 'installing'
  | 'starting'
  | 'online'
  | 'stopping'
  | 'crashed';

export interface InstallProgress {
  stage: string;
  percent: number;
  message: string;
}

export interface TpsSample {
  ts: number;
  tps: number;
  mspt: number | null;
  players: number;
}

export interface CrashDiagnosis {
  title: string;
  explanation: string;
  suspectFile: string | null;
  action: 'disable_mod' | 'increase_ram' | 'change_port' | 'open_console';
}

export interface BackupSchedule {
  intervalHours: number;
  /** Older scheduled backups are deleted; manual ones never are. */
  keep: number;
}

export interface ServerConfig {
  id: string;
  name: string;
  port: number;
  software: SoftwareId;
  version: string;
  jarFile: string | null;
  /** Installed build of the server software (Paper build, Fabric loader, Forge version). */
  build?: string;
  memoryMb: number;
  /** Use as much memory as the device can spare, instead of memoryMb. */
  memoryAuto?: boolean;
  jvmArgs: string;
  requiredJava: number;
  autoUpdate: 'ask' | 'auto' | 'off';
  /** Add mods that make the server faster, where the software supports it. */
  boost?: boolean;
  /** Start the server again when it crashes while running. */
  autoRestart?: boolean;
  /** Start the stopped server when somebody tries to join it. */
  wakeOnJoin?: boolean;
  /** Who may start it that way: anyone, or only players who have been on the server before. */
  wakeFor?: 'anyone' | 'known';
  /** Where players wait while the server starts. Automatic: only on devices that are strong enough. */
  lobby?: 'auto' | 'on' | 'off';
  /** Stop the server after this many minutes without players. */
  idleStopMinutes?: number | null;
  backupSchedule?: BackupSchedule | null;
  eulaAccepted?: boolean;
  bedrockCrossplay?: boolean;
  tunnelEnabled?: boolean;
  tunnelSubdomain?: string;
  tunnelToken?: string;
  /** Private key (PKCS#8, base64) that proves ownership of the public subdomain. */
  tunnelKey?: string;
  /** The relay accepted the key once, so the token must never be sent again. */
  tunnelKeyAccepted?: boolean;
  relayHost?: string;
  createdAt: string;
}

export interface ServerRuntimeState {
  status: ServerStatus;
  playersOnline: number;
  playersMax: number;
  playerNames: string[];
  startedAt: number | null;
  pid: number | null;
  javaPath: string | null;
  javaVersion: number | null;
  installProgress: InstallProgress | null;
  lastError: string | null;
  crashDiagnosis: CrashDiagnosis | null;
  tps: number | null;
  mspt: number | null;
  memoryUsedMb: number | null;
  /** Newer build for the same Minecraft version, when there is one. */
  availableBuild: string | null;
}

export interface ServerView extends Omit<ServerConfig, 'tunnelToken' | 'tunnelKey'>, ServerRuntimeState {
  address: string;
  lanAddress: string;
  publicDomain: string | null;
  bedrockPort: number | null;
  /** Whether the waiting lobby is used, and whether this device and version can run it. */
  lobbyOn: boolean;
  lobbySupported: boolean;
  tunnelStatus: 'disconnected' | 'connecting' | 'connected' | 'error';
  tunnelError: string | null;
}

export interface SoftwareInfo {
  id: SoftwareId;
  name: string;
  description: string;
  badge: string;
  supportsPlugins: boolean;
  supportsMods: boolean;
  /** The best choice for this device. */
  recommended?: boolean;
}

export interface SoftwareVersion {
  version: string;
  type: 'release' | 'snapshot' | 'beta';
  releaseTime?: string;
  build?: number;
}

export interface DeviceSpecs {
  hostname: string;
  osName: string;
  kernel: string;
  platform: string;
  arch: string;
  runtime: string;
  lanIp: string;
  cpuModel: string;
  cpuCores: number;
  cpuFreqMhz: number | null;
  gpuModel: string | null;
  memTotalMb: number;
  diskTotalGb: number;
  systemJavaVersion: number | null;
}

export interface TelemetryPoint {
  ts: number;
  cpuPercent: number;
  memPercent: number;
  memUsedMb: number;
  diskPercent: number;
  diskUsedGb: number;
  gpuPercent: number | null;
  cpuTempC: number | null;
}

export interface SystemStats {
  hostname: string;
  platform: string;
  arch: string;
  runtime: string;
  lanIp: string;
  cpuPercent: number;
  cpuCores: number;
  memTotalMb: number;
  memUsedMb: number;
  memFreeMb: number;
  /** Largest heap a server can use without starving the system. */
  maxHeapMb: number;
  diskTotalGb: number;
  diskUsedGb: number;
  diskFreeGb: number;
  gpuPercent: number | null;
  cpuTempC: number | null;
  uptimeSec: number;
  systemJavaVersion: number | null;
}

/** A piece of a console line with its own colour. */
export interface ConsolePart {
  text: string;
  color?: string;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
}

export interface ConsoleLine {
  id: number;
  timestamp: string;
  stream: 'stdout' | 'stderr' | 'system';
  text: string;
  /** The same text in colour, when the server sent colours. */
  parts?: ConsolePart[];
}

export type WsEvent =
  | { type: 'server:status'; serverId: string; state: ServerRuntimeState }
  | { type: 'server:console'; serverId: string; line: ConsoleLine }
  | { type: 'server:console_history'; serverId: string; lines: ConsoleLine[] }
  | { type: 'server:tps'; serverId: string; sample: TpsSample }
  | { type: 'server:updated'; server: ServerView }
  | { type: 'server:deleted'; serverId: string }
  | { type: 'system:stats'; stats: SystemStats; point: TelemetryPoint };
