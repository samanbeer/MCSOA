import { useCallback, useEffect, useRef, useState } from 'react';
import { api, getWsUrl } from './api';
import { CreateServerModal } from './components/CreateServerModal';
import { Sidebar } from './components/Sidebar';
import { TopBar } from './components/TopBar';
import { ComingSoonPage } from './pages/ComingSoonPage';
import { ConsolePage } from './pages/ConsolePage';
import { DashboardPage } from './pages/DashboardPage';
import { LogsPage } from './pages/LogsPage';
import { OptionsPage } from './pages/OptionsPage';
import { ServersPage } from './pages/ServersPage';
import { SoftwarePage } from './pages/SoftwarePage';
import type {
  ConsoleLine,
  NavTab,
  ServerView,
  SystemStats,
  WsEvent,
} from './types';

export default function App() {
  const [system, setSystem] = useState<SystemStats | null>(null);
  const [servers, setServers] = useState<ServerView[]>([]);
  const [selectedServerId, setSelectedServerId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<NavTab>('servers');
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [consoleLines, setConsoleLines] = useState<Record<string, ConsoleLine[]>>(
    {}
  );

  const wsRef = useRef<WebSocket | null>(null);

  const selectedServer =
    servers.find((s) => s.id === selectedServerId) ?? null;

  // Initial HTTP fetch
  useEffect(() => {
    void api.getSystem().then(setSystem).catch(() => {});
    void api
      .listServers()
      .then((list) => {
        setServers(list);
        if (list.length > 0) {
          setSelectedServerId(list[0].id);
          setActiveTab('server');
        }
      })
      .catch(() => {});
  }, []);

  // Persistent WebSocket with auto-reconnect
  useEffect(() => {
    let closed = false;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;

    const connect = () => {
      if (closed) return;
      const ws = new WebSocket(getWsUrl());
      wsRef.current = ws;

      ws.onmessage = (evt) => {
        try {
          const msg = JSON.parse(evt.data as string) as WsEvent;
          if (msg.type === 'system:stats') {
            setSystem(msg.stats);
          } else if (msg.type === 'server:status') {
            setServers((prev) =>
              prev.map((s) =>
                s.id === msg.serverId ? { ...s, ...msg.state } : s
              )
            );
          } else if (msg.type === 'server:updated') {
            setServers((prev) => {
              const exists = prev.some((s) => s.id === msg.server.id);
              if (exists) {
                return prev.map((s) =>
                  s.id === msg.server.id ? msg.server : s
                );
              }
              return [...prev, msg.server];
            });
          } else if (msg.type === 'server:deleted') {
            setServers((prev) => prev.filter((s) => s.id !== msg.serverId));
          } else if (msg.type === 'server:console_history') {
            setConsoleLines((prev) => ({
              ...prev,
              [msg.serverId]: msg.lines,
            }));
          } else if (msg.type === 'server:console') {
            setConsoleLines((prev) => {
              const curr = prev[msg.serverId] ?? [];
              const next = [...curr, msg.line];
              return {
                ...prev,
                [msg.serverId]:
                  next.length > 500 ? next.slice(next.length - 500) : next,
              };
            });
          }
        } catch {
          // Ignore invalid WS frames
        }
      };

      ws.onclose = () => {
        if (!closed) {
          reconnectTimer = setTimeout(connect, 2000);
        }
      };
    };

    connect();
    return () => {
      closed = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      wsRef.current?.close();
    };
  }, []);

  // Load console history whenever selected server changes
  useEffect(() => {
    if (!selectedServerId) return;
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(
        JSON.stringify({
          type: 'subscribe_console',
          serverId: selectedServerId,
        })
      );
    }
    void api
      .getConsole(selectedServerId)
      .then((lines) =>
        setConsoleLines((prev) => ({ ...prev, [selectedServerId]: lines }))
      )
      .catch(() => {});
  }, [selectedServerId]);

  const handleServerUpdated = useCallback((updated: ServerView) => {
    setServers((prev) => {
      const exists = prev.some((s) => s.id === updated.id);
      if (exists) return prev.map((s) => (s.id === updated.id ? updated : s));
      return [...prev, updated];
    });
  }, []);

  const handleCreated = (server: ServerView) => {
    handleServerUpdated(server);
    setSelectedServerId(server.id);
    setActiveTab('server');
    setCreateOpen(false);
  };

  const handleDeleted = (id: string) => {
    setServers((prev) => {
      const next = prev.filter((s) => s.id !== id);
      if (selectedServerId === id) {
        setSelectedServerId(next[0]?.id ?? null);
        if (next.length === 0) setActiveTab('servers');
      }
      return next;
    });
  };

  const handleSendCommand = (cmd: string) => {
    if (!selectedServerId) return;
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(
        JSON.stringify({
          type: 'command',
          serverId: selectedServerId,
          command: cmd,
        })
      );
    } else {
      void api.sendCommand(selectedServerId, cmd);
    }
  };

  const renderMain = () => {
    if (activeTab === 'servers' || !selectedServer) {
      return (
        <ServersPage
          servers={servers}
          onSelectServer={(id) => {
            setSelectedServerId(id);
            setActiveTab('server');
          }}
          onOpenCreate={() => setCreateOpen(true)}
          onDeleted={handleDeleted}
        />
      );
    }

    switch (activeTab) {
      case 'server':
        return (
          <DashboardPage
            server={selectedServer}
            onNavigate={setActiveTab}
            onServerUpdated={handleServerUpdated}
          />
        );
      case 'software':
        return (
          <SoftwarePage
            server={selectedServer}
            onServerUpdated={handleServerUpdated}
          />
        );
      case 'options':
        return (
          <OptionsPage
            server={selectedServer}
            maxMemoryMb={system?.memTotalMb ?? 4096}
          />
        );
      case 'console':
        return (
          <ConsolePage
            server={selectedServer}
            lines={consoleLines[selectedServer.id] ?? []}
            onSendCommand={handleSendCommand}
          />
        );
      case 'log':
        return <LogsPage server={selectedServer} />;
      case 'content':
        return (
          <ComingSoonPage
            title="Content"
            description="One-click plugin & mod browser (Modrinth / Hangar) for Paper and Fabric servers."
          />
        );
      case 'worlds':
        return (
          <ComingSoonPage
            title="Worlds"
            description="Upload, download, regenerate, and manage multiple worlds."
          />
        );
      case 'players':
        return (
          <ComingSoonPage
            title="Players"
            description="Manage Whitelist, Operators (OPs), Banned Players, and Banned IPs."
          />
        );
      case 'access':
        return (
          <ComingSoonPage
            title="Access"
            description="User accounts, password protection, and per-server permissions."
          />
        );
      case 'files':
        return (
          <ComingSoonPage
            title="Files"
            description="Full web file browser and config editor for your server directory."
          />
        );
      case 'backups':
        return (
          <ComingSoonPage
            title="Backups"
            description="Automated and one-click world & server backups."
          />
        );
    }
  };

  return (
    <div className="app-shell">
      <TopBar
        system={system}
        activeTab={activeTab}
        onSelectServers={() => setActiveTab('servers')}
        onGoHome={() =>
          setActiveTab(selectedServer ? 'server' : 'servers')
        }
      />

      <div className="app-body">
        <Sidebar
          server={selectedServer}
          activeTab={activeTab}
          collapsed={sidebarCollapsed}
          onToggleCollapse={() => setSidebarCollapsed((c) => !c)}
          onSelectTab={setActiveTab}
        />
        <main className="main-content">{renderMain()}</main>
      </div>

      {createOpen && (
        <CreateServerModal
          maxMemoryMb={system?.memTotalMb ?? 4096}
          onCreated={handleCreated}
          onClose={() => setCreateOpen(false)}
        />
      )}
    </div>
  );
}
