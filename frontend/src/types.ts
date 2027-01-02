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

export interface ServerView {
  id: string;
  name: string;
  port: number;
  software: SoftwareId;
  version: string;
  jarFile: string | null;
  build?: string;
  /** Heap in use, or the one the server would start with. */
  memoryMb: number;
  /** Use as much memory as the device can spare, instead of memoryMb. */
  memoryAuto?: boolean;
  jvmArgs: string;
  requiredJava: number;
  autoUpdate: 'ask' | 'auto' | 'off';
  /** Add mods that make the server faster, where the software supports it. */
  boost?: boolean;
  /** Start the server again when it crashes while running. */
  /** Start the stopped server when somebody tries to join it. */
  wakeOnJoin?: boolean;
  wakeFor?: 'anyone' | 'known';
  lobby?: 'auto' | 'on' | 'off';
  lobbyOn: boolean;
  lobbySupported: boolean;
  idleStopMinutes?: number | null;
  autoRestart?: boolean;
  backupSchedule?: BackupSchedule | null;
  eulaAccepted?: boolean;
  bedrockCrossplay?: boolean;
  createdAt: string;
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
  crashDiagnosis?: CrashDiagnosis | null;
  tps: number | null;
  mspt: number | null;
  memoryUsedMb?: number | null;
  availableBuild?: string | null;
  address: string;
  lanAddress?: string;
  publicDomain?: string | null;
  bedrockPort?: number | null;
  tunnelStatus?: 'disconnected' | 'connecting' | 'connected' | 'error';
  tunnelError?: string | null;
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

export interface TelemetryResponse {
  specs: DeviceSpecs;
  stats: SystemStats;
  history: TelemetryPoint[];
  tps: Record<string, TpsSample[]>;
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

export interface ServerOptionsResponse {
  properties: Record<string, string>;
  jvm: {
    memoryMb: number;
    memoryAuto: boolean;
    jvmArgs: string;
    port: number;
    autoUpdate: 'ask' | 'auto' | 'off';
    requiredJava: number;
  };
}

export interface LogFileInfo {
  name: string;
  size: number;
  modifiedAt: string;
}

export interface PlayerEntry {
  uuid: string;
  name: string;
  level?: number;
  reason?: string;
}

export interface BanIpEntry {
  ip: string;
  reason?: string;
}

export interface PlayersData {
  online: string[];
  whitelist: PlayerEntry[];
  ops: PlayerEntry[];
  bannedPlayers: PlayerEntry[];
  bannedIps: BanIpEntry[];
}

export interface FileEntry {
  name: string;
  path: string;
  isDirectory: boolean;
  size: number;
  modifiedAt: string;
}

export interface WorldInfo {
  name: string;
  dimension: string;
  sizeMb: number;
  modifiedAt: string;
}

export interface WorldsData {
  levelName: string;
  seed: string;
  levelType: string;
  worlds: WorldInfo[];
}

export interface ContentHit {
  projectId: string;
  source: 'modrinth' | 'curseforge';
  kind: 'plugin' | 'mod' | 'modpack';
  slug: string;
  title: string;
  description: string;
  downloads: number;
  iconUrl: string | null;
  author: string;
}

export interface InstalledContentItem {
  filename: string;
  displayName?: string;
  enabled: boolean;
  sizeKb: number;
  modifiedAt: string;
}

export interface BackupInfo {
  filename: string;
  sizeMb: number;
  createdAt: string;
}

export type Permission =
  | 'start'
  | 'stop'
  | 'console'
  | 'log'
  | 'players'
  | 'options'
  | 'tunnel'
  | 'create'
  | 'delete'
  | 'storage'
  | 'files'
  | 'worlds'
  | 'content'
  | 'backups'
  | 'software';

export interface AuthUser {
  id?: string;
  sub?: string;
  username: string;
  role: 'admin' | 'operator' | 'viewer';
  /** Missing for viewers. */
  permissions?: Permission[];
  createdAt?: string;
}

export interface TunnelInfo {
  enabled: boolean;
  subdomain: string;
  relayHost: string;
  baseDomain: string;
  status: 'disconnected' | 'connecting' | 'connected' | 'error';
  publicDomain: string | null;
  error: string | null;
}

export interface StorageRuntimeItem {
  name: string;
  label: string;
  bytes: number;
  inUseBy: string[];
  runningBy: string[];
}

export interface StorageServerItem {
  id: string;
  name: string;
  software: SoftwareId;
  version: string;
  status: ServerStatus;
  bytes: number;
}

export interface StorageBackupItem {
  serverId: string;
  serverName: string;
  filename: string;
  bytes: number;
  createdAt: string;
}

export interface StorageBreakdown {
  runtimes: StorageRuntimeItem[];
  servers: StorageServerItem[];
  backups: StorageBackupItem[];
  runtimesBytes: number;
  serversBytes: number;
  backupsBytes: number;
  cacheBytes: number;
  totalDataBytes: number;
}

export interface AndroidAppInfo {
  appVersion: string;
  appVersionCode: number;
  coreVersion: string;
  mode: string;
  modeLabel: string;
  isRootMode: boolean;
  permissions: {
    notifications: boolean;
    batteryOptimization: boolean;
    installUnknownApps: boolean;
    rootAccess: boolean;
  };
  storage: {
    systemTotalBytes: number;
    systemFreeBytes: number;
    mcsoaTotalBytes: number;
    rootfsBytes: number;
    cacheBytes: number;
    scanning?: boolean;
  };
}

/** Possible reasons why a server lags. */
export interface Slowness {
  tps: number | null;
  causes: Array<{ id: string; title: string; advice: string }>;
  suggested: { viewDistance: number; simulationDistance: number };
}

export interface Ping {
  ms: number;
  jitter: number;
  lostPercent: number;
  rating: 'good' | 'fair' | 'bad';
}

export interface Connection {
  router: Ping | null;
  internet: Ping | null;
  rating: Ping['rating'];
  advice: string;
}

/** Another app on a rooted phone. */
export interface PhoneApp {
  package: string;
  memoryMb: number;
  cpuPercent: number;
  canStop: boolean;
}

export interface McsoaAndroidBridgeApi {
  isAndroidApp(): boolean;
  getAppInfoJson(): string;
  requestStorageScan?(force: boolean): void;
  requestPermission(type: 'notifications' | 'battery' | 'install_unknown' | 'root'): void;
  switchExecutionMode(): void;
  checkForUpdates(): void;
  getBetaUpdates?(): boolean;
  setBetaUpdates?(enabled: boolean): void;
  showAppLogs(): void;
  restartMcsoa(): void;
  stopMcsoa(): void;
  clearAndroidCache(): string;
  isPowerSaveMode?(): boolean;
  openAppList?(): void;
}

declare global {
  interface Window {
    McsoaAndroid?: McsoaAndroidBridgeApi;
    __mcsoaOnStorageReady?: (storage: AndroidAppInfo['storage']) => void;
  }
}

export type NavTab =
  | 'servers'
  | 'server'
  | 'console'
  | 'log'
  | 'options'
  | 'software'
  | 'content'
  | 'worlds'
  | 'players'
  | 'access'
  | 'files'
  | 'backups'
  | 'tunnels'
  | 'taskmanager'
  | 'appsettings';

export type WsEvent =
  | { type: 'server:status'; serverId: string; state: Partial<ServerView> }
  | { type: 'server:console'; serverId: string; line: ConsoleLine }
  | { type: 'server:console_history'; serverId: string; lines: ConsoleLine[] }
  | { type: 'server:tps'; serverId: string; sample: TpsSample }
  | { type: 'server:updated'; server: ServerView }
  | { type: 'server:deleted'; serverId: string }
  | { type: 'system:stats'; stats: SystemStats; point: TelemetryPoint };

/** A server being moved from this device. */
export interface SendStatus {
  serverId: string;
  code: string;
  expiresAt: number;
  state: 'waiting' | 'connected' | 'sending' | 'sent' | 'done' | 'failed';
  totalBytes: number;
  sentBytes: number;
  peerName: string | null;
  error: string | null;
}

/** A server being moved to this device. */
export interface ReceiveStatus {
  state: 'connecting' | 'receiving' | 'done' | 'failed';
  name: string | null;
  from: string | null;
  totalBytes: number;
  receivedBytes: number;
  serverId: string | null;
  error: string | null;
  warning: string | null;
}
