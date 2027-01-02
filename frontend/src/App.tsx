import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, getWsUrl } from './api';
import { AccessContext, describeAccess } from './access';
import { CreateServerModal } from './components/CreateServerModal';
import { LoginScreen } from './components/LoginScreen';
import { MobileBottomNav } from './components/MobileBottomNav';
import { Sidebar } from './components/Sidebar';
import { TopBar } from './components/TopBar';
import { AccessPage } from './pages/AccessPage';
import { AppSettingsPage } from './pages/AppSettingsPage';
import { BackupsPage } from './pages/BackupsPage';
import { ConsolePage } from './pages/ConsolePage';
import { ContentPage } from './pages/ContentPage';
import { DashboardPage } from './pages/DashboardPage';
import { FilesPage } from './pages/FilesPage';
import { LogsPage } from './pages/LogsPage';
import { OptionsPage } from './pages/OptionsPage';
import { PlayersPage } from './pages/PlayersPage';
import { ServersPage } from './pages/ServersPage';
import { SoftwarePage } from './pages/SoftwarePage';
import { TaskManagerPage } from './pages/TaskManagerPage';
import { TunnelsPage } from './pages/TunnelsPage';
import { WorldsPage } from './pages/WorldsPage';
import type {
  AuthUser,
  ConsoleLine,
  NavTab,
  ServerView,
  SystemStats,
  TelemetryPoint,
  TpsSample,
  WsEvent,
} from './types';

const NO_SAMPLES: TpsSample[] = [];

const VALID_TABS: NavTab[] = [
  'servers',
  'server',
  'console',
  'log',
  'options',
  'software',
  'content',
  'worlds',
  'players',
  'access',
  'files',
  'backups',
  'tunnels',
  'taskmanager',
  'appsettings',
];

function tabFromPath(pathname: string): NavTab | null {
  const seg = pathname.replace(/^\/+|\/+$/g, '').split('/')[0]?.toLowerCase();
  if (seg && VALID_TABS.includes(seg as NavTab)) {
    return seg as NavTab;
  }
  return null;
}

export default function App() {
  const [authRequired, setAuthRequired] = useState(false);
  const [setupRequired, setSetupRequired] = useState(false);
  const [user, setUser] = useState<AuthUser | null>(null);

  const [system, setSystem] = useState<SystemStats | null>(null);
  const [telemetryHistory, setTelemetryHistory] = useState<TelemetryPoint[]>([]);
  const [tpsHistories, setTpsHistories] = useState<Record<string, TpsSample[]>>({});
  const [servers, setServers] = useState<ServerView[]>([]);
  const [selectedServerId, setSelectedServerId] = useState<string | null>(() => {
    try {
      return localStorage.getItem('mc_selected_server');
    } catch {
      return null;
    }
  });
  const [activeTab, setActiveTab] = useState<NavTab>(
    () => tabFromPath(window.location.pathname) ?? 'server'
  );
  const [softwareInitialTab, setSoftwareInitialTab] = useState<'modpacks' | null>(null);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [deferredPwaPrompt, setDeferredPwaPrompt] = useState<
    (Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> }) | null
  >(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [consoleLines, setConsoleLines] = useState<Record<string, ConsoleLine[]>>(
    {}
  );

  const wsRef = useRef<WebSocket | null>(null);

  const selectedServer =
    servers.find((s) => s.id === selectedServerId) ?? null;

  // Pumpkin runs neither plugins nor mods
  const hidesContent = selectedServer?.software === 'pumpkin';
  const access = useMemo(() => {
    const all = describeAccess(user);
    return hidesContent
      ? { ...all, canOpen: (tab: NavTab) => tab !== 'content' && all.canOpen(tab) }
      : all;
  }, [user, hidesContent]);

  const loadInitialData = useCallback(async () => {
    const auth = await api.getAuthStatus().catch(() => null);
    if (auth && auth.enabled && !auth.authenticated) {
      setSetupRequired(auth.setupRequired);
      setAuthRequired(true);
      return;
    }
    setAuthRequired(false);
    setUser(auth?.enabled ? auth.user : null);

    void api.getSystem().then(setSystem).catch(() => {});
    void api
      .getTelemetry()
      .then((res) => {
        setTelemetryHistory(res.history);
        setTpsHistories(res.tps);
      })
      .catch(() => {});
    void api
      .listServers()
      .then((list) => {
        setServers(list);
        if (list.length > 0) {
          setSelectedServerId((prev) => {
            const valid = prev && list.some((s) => s.id === prev) ? prev : list[0].id;
            try {
              localStorage.setItem('mc_selected_server', valid);
            } catch {}
            return valid;
          });
          const urlTab = tabFromPath(window.location.pathname);
          if (!urlTab) {
            setActiveTab('server');
            window.history.replaceState({ tab: 'server' }, '', '/server');
          }
        } else {
          const urlTab = tabFromPath(window.location.pathname);
          if (!urlTab || (urlTab !== 'taskmanager' && urlTab !== 'access')) {
            setActiveTab('servers');
            window.history.replaceState({ tab: 'servers' }, '', '/servers');
          }
        }
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    void loadInitialData();
  }, [loadInitialData]);

  // Persistent WebSocket with auto-reconnect
  useEffect(() => {
    if (authRequired) return;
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
            if (msg.point) {
              setTelemetryHistory((prev) => {
                const next = [...prev, msg.point];
                return next.length > 60 ? next.slice(next.length - 60) : next;
              });
            }
          } else if (msg.type === 'server:status') {
            setServers((prev) =>
              prev.map((s) =>
                s.id === msg.serverId ? { ...s, ...msg.state } : s
              )
            );
          } else if (msg.type === 'server:tps') {
            setTpsHistories((prev) => {
              const curr = prev[msg.serverId] ?? [];
              const next = [...curr, msg.sample];
              return {
                ...prev,
                [msg.serverId]: next.length > 60 ? next.slice(next.length - 60) : next,
              };
            });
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

      ws.onclose = (evt) => {
        if (evt.code === 4401) {
          // Signed out on the server: show the login instead of reconnecting forever
          void loadInitialData();
        }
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
  }, [authRequired, loadInitialData]);

  useEffect(() => {
    if (!selectedServerId || authRequired) return;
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
  }, [selectedServerId, authRequired]);

  const handleServerUpdated = useCallback((updated: ServerView) => {
    setServers((prev) => {
      const exists = prev.some((s) => s.id === updated.id);
      if (exists) return prev.map((s) => (s.id === updated.id ? updated : s));
      return [...prev, updated];
    });
  }, []);

  const navigateTab = useCallback((nextTab: NavTab, pushUrl = true) => {
    if (pushUrl && window.location.pathname !== `/${nextTab}`) {
      window.history.pushState({ tab: nextTab }, '', `/${nextTab}`);
    }
    setActiveTab(nextTab);
  }, []);

  // Left over from another server or an old link
  useEffect(() => {
    if (hidesContent && activeTab === 'content') navigateTab('server');
  }, [hidesContent, activeTab, navigateTab]);

  useEffect(() => {
    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferredPwaPrompt(
        e as Event & {
          prompt: () => Promise<void>;
          userChoice: Promise<{ outcome: string }>;
        }
      );
    };
    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    return () =>
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
  }, []);

  const handleInstallPwa = async () => {
    if (!deferredPwaPrompt) return;
    await deferredPwaPrompt.prompt();
    await deferredPwaPrompt.userChoice;
    setDeferredPwaPrompt(null);
  };

  useEffect(() => {
    const onPop = () => {
      const next = tabFromPath(window.location.pathname) ?? 'server';
      navigateTab(next, false);
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, [navigateTab]);

  const selectServerAndNavigate = useCallback(
    (id: string, tab: NavTab = 'server') => {
      setSelectedServerId(id);
      try {
        localStorage.setItem('mc_selected_server', id);
      } catch {}
      navigateTab(tab);
    },
    [navigateTab]
  );

  const handleCreated = (server: ServerView) => {
    handleServerUpdated(server);
    selectServerAndNavigate(server.id, 'server');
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

  const handleInitTelemetry = useCallback(
    (history: TelemetryPoint[], tps: Record<string, TpsSample[]>) => {
      setTelemetryHistory(history);
      setTpsHistories(tps);
    },
    []
  );

  if (authRequired) {
    return <LoginScreen setup={setupRequired} onSignedIn={loadInitialData} />;
  }

  const renderMain = () => {
    if (!access.canOpen(activeTab)) {
      return (
        <div className="page-container">
          <div className="option-card">
            You do not have permission to open this page. The admin of this panel can allow it under
            Access.
          </div>
        </div>
      );
    }

    if (activeTab === 'taskmanager') {
      return (
        <TaskManagerPage
          system={system}
          history={telemetryHistory}
          servers={servers}
          selectedServer={selectedServer}
          tpsHistories={tpsHistories}
          onInitTelemetry={handleInitTelemetry}
        />
      );
    }

    if (activeTab === 'appsettings') {
      return <AppSettingsPage onServerDeleted={handleDeleted} />;
    }

    if (activeTab === 'access') {
      return (
        <AccessPage
          onLoginRequired={() => {
            setSetupRequired(false);
            setAuthRequired(true);
          }}
        />
      );
    }

    if (activeTab === 'servers' || !selectedServer) {
      return (
        <ServersPage
          servers={servers}
          onSelectServer={(id) => selectServerAndNavigate(id, 'server')}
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
            system={system}
            tpsSamples={tpsHistories[selectedServer.id] ?? NO_SAMPLES}
            onNavigate={navigateTab}
            onServerUpdated={handleServerUpdated}
          />
        );
      case 'software':
        return (
          <SoftwarePage
            server={selectedServer}
            initialTab={softwareInitialTab}
            onInitialTabConsumed={() => setSoftwareInitialTab(null)}
            onNavigate={navigateTab}
            onServerUpdated={handleServerUpdated}
          />
        );
      case 'options':
        return (
          <OptionsPage
            server={selectedServer}
            maxHeapMb={system?.maxHeapMb ?? 2048}
            onServerUpdated={handleServerUpdated}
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
          <ContentPage
            server={selectedServer}
            onOpenModpacks={() => {
              setSoftwareInitialTab('modpacks');
              navigateTab('software');
            }}
          />
        );
      case 'worlds':
        return <WorldsPage server={selectedServer} />;
      case 'players':
        return <PlayersPage server={selectedServer} />;
      case 'files':
        return <FilesPage server={selectedServer} />;
      case 'backups':
        return (
          <BackupsPage server={selectedServer} onServerUpdated={handleServerUpdated} />
        );
      case 'tunnels':
        return (
          <TunnelsPage
            server={selectedServer}
            onServerUpdated={handleServerUpdated}
          />
        );
    }
  };

  return (
    <AccessContext.Provider value={access}>
    <div className="app-shell">
      <TopBar
        system={system}
        activeTab={activeTab}
        mobileMenuOpen={mobileMenuOpen}
        canInstallPwa={Boolean(deferredPwaPrompt)}
        onToggleMobileMenu={() => setMobileMenuOpen((o) => !o)}
        onInstallPwa={() => void handleInstallPwa()}
        onSelectServers={() => {
          setMobileMenuOpen(false);
          navigateTab('servers');
        }}
        onSelectTaskManager={() => {
          setMobileMenuOpen(false);
          navigateTab('taskmanager');
        }}
        onGoHome={() => {
          setMobileMenuOpen(false);
          navigateTab(selectedServer ? 'server' : 'servers');
        }}
      />

      <div className="app-body">
        <Sidebar
          server={selectedServer}
          activeTab={activeTab}
          collapsed={sidebarCollapsed}
          mobileOpen={mobileMenuOpen}
          onToggleCollapse={() => setSidebarCollapsed((c) => !c)}
          onCloseMobile={() => setMobileMenuOpen(false)}
          onSelectTab={navigateTab}
        />
        <main className="main-content">
          <div
            key={`${activeTab}:${selectedServerId ?? 'none'}`}
            className="page-transition-wrap"
          >
            {renderMain()}
          </div>
        </main>
      </div>

      <MobileBottomNav
        activeTab={activeTab}
        hasServer={Boolean(selectedServer)}
        onSelectTab={navigateTab}
      />

      {createOpen && (
        <CreateServerModal
          maxHeapMb={system?.maxHeapMb ?? 2048}
          onCreated={handleCreated}
          onClose={() => setCreateOpen(false)}
        />
      )}
    </div>
    </AccessContext.Provider>
  );
}
