export type SoftwareId = 'vanilla' | 'paper' | 'fabric';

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

export interface ServerView {
  id: string;
  name: string;
  port: number;
  software: SoftwareId;
  version: string;
  jarFile: string | null;
  memoryMb: number;
  jvmArgs: string;
  requiredJava: number;
  autoUpdate: 'ask' | 'auto' | 'off';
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
  address: string;
}

export interface SoftwareInfo {
  id: SoftwareId;
  name: string;
  description: string;
  badge: string;
  supportsPlugins: boolean;
  supportsMods: boolean;
}

export interface SoftwareVersion {
  version: string;
  type: 'release' | 'snapshot' | 'beta';
  releaseTime?: string;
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
  diskTotalGb: number;
  diskUsedGb: number;
  diskFreeGb: number;
  uptimeSec: number;
  systemJavaVersion: number | null;
}

export interface ConsoleLine {
  id: number;
  timestamp: string;
  stream: 'stdout' | 'stderr' | 'system';
  text: string;
}

export interface ServerOptionsResponse {
  properties: Record<string, string>;
  jvm: {
    memoryMb: number;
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
  | 'backups';

export type WsEvent =
  | { type: 'server:status'; serverId: string; state: Partial<ServerView> }
  | { type: 'server:console'; serverId: string; line: ConsoleLine }
  | { type: 'server:console_history'; serverId: string; lines: ConsoleLine[] }
  | { type: 'server:updated'; server: ServerView }
  | { type: 'server:deleted'; serverId: string }
  | { type: 'system:stats'; stats: SystemStats };
