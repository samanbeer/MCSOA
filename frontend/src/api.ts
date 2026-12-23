import type {
  ConsoleLine,
  LogFileInfo,
  ServerOptionsResponse,
  ServerView,
  SoftwareId,
  SoftwareInfo,
  SoftwareVersion,
  SystemStats,
} from './types';

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
    ...init,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error((data as { error?: string }).error || `HTTP ${res.status}`);
  }
  return data as T;
}

export const api = {
  getSystem: () => request<SystemStats>('/api/system'),

  listServers: () =>
    request<{ servers: ServerView[] }>('/api/servers').then((r) => r.servers),

  createServer: (payload: {
    name: string;
    software: SoftwareId;
    version: string;
    memoryMb?: number;
    port?: number;
  }) =>
    request<{ server: ServerView }>('/api/servers', {
      method: 'POST',
      body: JSON.stringify(payload),
    }).then((r) => r.server),

  updateServer: (
    id: string,
    patch: { name?: string; autoUpdate?: 'ask' | 'auto' | 'off' }
  ) =>
    request<{ server: ServerView }>(`/api/servers/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }).then((r) => r.server),

  deleteServer: (id: string) =>
    request<{ ok: boolean }>(`/api/servers/${id}`, { method: 'DELETE' }),

  startServer: (id: string) =>
    request<{ server: ServerView }>(`/api/servers/${id}/start`, {
      method: 'POST',
    }).then((r) => r.server),

  stopServer: (id: string) =>
    request<{ server: ServerView }>(`/api/servers/${id}/stop`, {
      method: 'POST',
    }).then((r) => r.server),

  restartServer: (id: string) =>
    request<{ server: ServerView }>(`/api/servers/${id}/restart`, {
      method: 'POST',
    }).then((r) => r.server),

  sendCommand: (id: string, command: string) =>
    request<{ ok: boolean }>(`/api/servers/${id}/command`, {
      method: 'POST',
      body: JSON.stringify({ command }),
    }),

  getConsole: (id: string) =>
    request<{ lines: ConsoleLine[] }>(`/api/servers/${id}/console`).then(
      (r) => r.lines
    ),

  clearConsole: (id: string) =>
    request<{ ok: boolean }>(`/api/servers/${id}/console`, {
      method: 'DELETE',
    }),

  listSoftware: () =>
    request<{ software: SoftwareInfo[] }>('/api/software').then(
      (r) => r.software
    ),

  listSoftwareVersions: (software: SoftwareId, snapshots = false) =>
    request<{ versions: SoftwareVersion[] }>(
      `/api/software/${software}/versions?snapshots=${snapshots}`
    ).then((r) => r.versions),

  installSoftware: (id: string, software: SoftwareId, version: string) =>
    request<{ server: ServerView }>(`/api/servers/${id}/software`, {
      method: 'POST',
      body: JSON.stringify({ software, version }),
    }).then((r) => r.server),

  getOptions: (id: string) =>
    request<ServerOptionsResponse>(`/api/servers/${id}/options`),

  saveOptions: (
    id: string,
    payload: {
      properties?: Record<string, string>;
      jvm?: {
        memoryMb?: number;
        jvmArgs?: string;
        port?: number;
        autoUpdate?: 'ask' | 'auto' | 'off';
      };
    }
  ) =>
    request<ServerOptionsResponse>(`/api/servers/${id}/options`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  listLogs: (id: string) =>
    request<{ files: LogFileInfo[] }>(`/api/servers/${id}/logs`).then(
      (r) => r.files
    ),

  readLog: (id: string, filename: string) =>
    request<{ filename: string; content: string }>(
      `/api/servers/${id}/logs/${encodeURIComponent(filename)}`
    ),
};

export function getWsUrl(): string {
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}/ws`;
}
