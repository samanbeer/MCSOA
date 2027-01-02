import {
  AlertTriangle,
  Check,
  Cog,
  Copy,
  Cpu,
  Gauge,
  Globe,
  Loader2,
  MemoryStick,
  Plug,
  Power,
  RotateCw,
  Shuffle,
  SlidersHorizontal,
  Smartphone,
  Square,
  Tag,
  Users,
} from 'lucide-react';
import { useState } from 'react';
import { useAccess } from '../access';
import { api } from '../api';
import { ConnectModal } from '../components/ConnectModal';
import { EulaModal } from '../components/EulaModal';
import { SlowServerModal } from '../components/SlowServerModal';
import type { NavTab, ServerView, SystemStats, TpsSample } from '../types';

interface DashboardPageProps {
  server: ServerView;
  system: SystemStats | null;
  tpsSamples: TpsSample[];
  onNavigate: (tab: NavTab) => void;
  onServerUpdated: (server: ServerView) => void;
}

const SOFTWARE_LABELS: Record<ServerView['software'], string> = {
  vanilla: 'Vanilla',
  paper: 'Paper',
  fabric: 'Fabric',
  forge: 'Forge',
  neoforge: 'NeoForge',
  pumpkin: 'Pumpkin',
};

const SLOW_TPS = 17;
const SLOW_SAMPLES = 3;

export function DashboardPage({
  server,
  system,
  tpsSamples,
  onNavigate,
  onServerUpdated,
}: DashboardPageProps) {
  const { can, canOpen, isViewer } = useAccess();
  const [connectOpen, setConnectOpen] = useState(false);
  const [eulaOpen, setEulaOpen] = useState(false);
  const [slowOpen, setSlowOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [fixingCrash, setFixingCrash] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isRunning = server.status === 'online' || server.status === 'starting';
  const isBusyState =
    server.status === 'installing' || server.status === 'stopping';

  // One slow moment is normal, so several measurements in a row have to agree
  const lately = tpsSamples.slice(-SLOW_SAMPLES);
  const isSlow =
    server.status === 'online' &&
    lately.length === SLOW_SAMPLES &&
    lately.every((s) => s.tps < SLOW_TPS);

  const crashAction = server.crashDiagnosis?.action;
  const canFixCrash =
    crashAction === 'disable_mod'
      ? can('content') && can('start')
      : canOpen(crashAction === 'open_console' ? 'console' : 'options');

  const handleCopy = () => {
    void navigator.clipboard?.writeText(server.address);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  const handleStart = async () => {
    if (server.eulaAccepted === false) {
      setEulaOpen(true);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const updated = await api.startServer(server.id);
      onServerUpdated(updated);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleAcceptEulaAndStart = async () => {
    setEulaOpen(false);
    setBusy(true);
    setError(null);
    try {
      await api.acceptEula(server.id);
      const updated = await api.startServer(server.id);
      onServerUpdated(updated);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleStop = async () => {
    setBusy(true);
    setError(null);
    try {
      const updated = await api.stopServer(server.id);
      onServerUpdated(updated);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleRestart = async () => {
    setBusy(true);
    setError(null);
    try {
      const updated = await api.restartServer(server.id);
      onServerUpdated(updated);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleAutoFixCrash = async () => {
    const diag = server.crashDiagnosis;
    if (!diag) return;
    if (diag.action === 'disable_mod' && diag.suspectFile) {
      setFixingCrash(true);
      setError(null);
      try {
        await api.toggleContent(server.id, diag.suspectFile);
        const updated = await api.startServer(server.id);
        onServerUpdated(updated);
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      } finally {
        setFixingCrash(false);
      }
    } else if (diag.action === 'increase_ram' || diag.action === 'change_port') {
      onNavigate('options');
    } else {
      onNavigate('console');
    }
  };

  const handleAutoUpdateChange = async (value: 'ask' | 'auto' | 'off') => {
    try {
      const updated = await api.updateServer(server.id, { autoUpdate: value });
      onServerUpdated(updated);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleAutoRestartChange = async (autoRestart: boolean) => {
    try {
      onServerUpdated(await api.updateServer(server.id, { autoRestart }));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleInstallUpdate = async () => {
    setError(null);
    try {
      onServerUpdated(await api.installSoftware(server.id, server.software, server.version));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const renderStatusText = () => {
    switch (server.status) {
      case 'offline':
        return (
          <>
            <Square size={18} fill="currentColor" /> Offline
          </>
        );
      case 'installing':
        return (
          <>
            <Loader2 size={20} className="spin" />
            {server.installProgress?.message || 'Installing...'}
          </>
        );
      case 'starting':
        return (
          <>
            <Loader2 size={20} className="spin" />
            {server.installProgress?.message || 'Starting...'}
          </>
        );
      case 'stopping':
        return (
          <>
            <Loader2 size={20} className="spin" /> Stopping...
          </>
        );
      case 'online':
        return (
          <>
            <Check size={22} strokeWidth={3} /> Online ({server.playersOnline} /{' '}
            {server.playersMax} players)
          </>
        );
      case 'crashed':
        return (
          <>
            <AlertTriangle size={20} /> Crashed
          </>
        );
    }
  };

  return (
    <div className="page-container">
      <div className="page-header">
        <h1 className="page-title">Server</h1>
      </div>

      {error && <div className="alert-error">{error}</div>}

      {server.crashDiagnosis && (
        <div
          style={{
            background: '#fef2f2',
            border: '1px solid #fca5a5',
            borderLeft: '5px solid #e5242b',
            borderRadius: 8,
            padding: '14px 16px',
            marginBottom: 18,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 14,
            flexWrap: 'wrap',
          }}
        >
          <div style={{ flex: 1, minWidth: 220 }}>
            <div
              style={{
                fontWeight: 800,
                fontSize: 15,
                color: '#991b1b',
                display: 'flex',
                alignItems: 'center',
                gap: 7,
              }}
            >
              <AlertTriangle size={17} />
              Crash Analyzer: {server.crashDiagnosis.title}
            </div>
            <div style={{ fontSize: 13, color: '#7f1d1d', marginTop: 4, lineHeight: 1.5 }}>
              {server.crashDiagnosis.explanation}
            </div>
          </div>

          <button
            className="btn-green"
            disabled={fixingCrash || !canFixCrash}
            onClick={() => void handleAutoFixCrash()}
          >
            {fixingCrash && <Loader2 size={14} className="spin" />}
            {server.crashDiagnosis.action === 'disable_mod' &&
            server.crashDiagnosis.suspectFile
              ? `Disable ${server.crashDiagnosis.suspectFile} & Restart`
              : server.crashDiagnosis.action === 'increase_ram'
              ? 'Increase RAM in Options'
              : server.crashDiagnosis.action === 'change_port'
              ? 'Change Port in Options'
              : 'Inspect Console'}
          </button>
        </div>
      )}

      {!server.crashDiagnosis && server.lastError && (
        <div className="alert-error">{server.lastError}</div>
      )}

      {/* Hero Address & Status Bar */}
      <div className="hero-card">
        <div className="hero-address">{server.address}</div>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 10,
            flexWrap: 'wrap',
            marginTop: 4,
          }}
        >
          <button className="connect-pill" onClick={() => setConnectOpen(true)}>
            <Plug size={14} />
            Connect
          </button>
          {!server.publicDomain && can('tunnel') && (
            <button
              className="connect-pill"
              style={{
                background: '#0ea5e9',
                color: '#ffffff',
                borderColor: '#0ea5e9',
              }}
              onClick={() => onNavigate('tunnels')}
            >
              <Globe size={14} />
              Get free worldwide IP
            </button>
          )}
        </div>
        {!server.publicDomain && can('tunnel') && (
          <div
            style={{
              marginTop: 8,
              fontSize: 12.5,
              color: '#9ca3af',
              fontWeight: 500,
            }}
          >
            so your friends can join from anywhere
          </div>
        )}
      </div>

      {(() => {
        const installPct = server.installProgress
          ? Math.max(0, Math.min(100, server.installProgress.percent))
          : null;
        return (
          <div
            className={`status-banner ${server.status}${
              installPct !== null ? ' has-progress' : ''
            }`}
          >
            {installPct !== null && (
              <div
                className="status-banner-progress"
                style={{ width: `${installPct}%` }}
                aria-hidden="true"
              />
            )}
            <span className="status-banner-content">
              {renderStatusText()}
              {installPct !== null && (
                <span className="status-banner-pct">{installPct}%</span>
              )}
            </span>
          </div>
        );
      })()}

      {/* Power Controls */}
      <div className="power-actions">
        {!isRunning ? (
          <button
            className="btn-start-big"
            onClick={handleStart}
            disabled={busy || isBusyState || !can('start')}
            title={can('start') ? undefined : 'You do not have permission to start the server'}
          >
            <Power size={24} strokeWidth={2.8} />
            Start
          </button>
        ) : (
          <>
            <button
              className="btn-stop-big"
              onClick={handleStop}
              disabled={busy || !can('stop')}
            >
              <Square size={18} fill="currentColor" />
              Stop
            </button>
            <button
              className="btn-restart-big"
              onClick={handleRestart}
              disabled={busy || !can('stop')}
            >
              <RotateCw size={18} />
              Restart
            </button>
          </>
        )}
      </div>

      {server.status === 'online' && !isViewer && (
        <div className={`slow-bar ${isSlow ? 'slow' : ''}`}>
          {isSlow && <strong>The server does not keep up.</strong>}
          <button className={isSlow ? 'btn-dark' : 'btn-outline'} onClick={() => setSlowOpen(true)}>
            <Gauge size={14} /> Why does it lag?
          </button>
        </div>
      )}

      {/* Exaroton-style 4 Live Stat Widgets */}
      {(() => {
        const memUsedMb =
          server.status === 'online' && typeof server.memoryUsedMb === 'number'
            ? server.memoryUsedMb
            : null;
        const ramPct =
          memUsedMb !== null && server.memoryMb > 0
            ? Math.min(100, (memUsedMb / server.memoryMb) * 100)
            : null;
        const cpuPct = system ? system.cpuPercent : 0;
        const tpsVal = server.status === 'online' ? server.tps : null;
        const tpsColor =
          tpsVal === null
            ? undefined
            : tpsVal >= 18
            ? undefined
            : tpsVal >= 15
            ? '#e69100'
            : '#e5242b';
        const ramColor =
          ramPct === null
            ? undefined
            : ramPct >= 92
            ? '#e5242b'
            : ramPct >= 80
            ? '#e69100'
            : undefined;
        const cpuColor = cpuPct >= 90 ? '#e5242b' : cpuPct >= 80 ? '#e69100' : undefined;

        return (
          <div className="ex-stat-widgets">
            <button
              type="button"
              className="ex-stat-widget"
              disabled={!canOpen('players')}
              onClick={() => onNavigate('players')}
              title={
                server.playerNames.length > 0
                  ? `Online: ${server.playerNames.join(', ')}`
                  : 'Manage players'
              }
            >
              <div className="ex-stat-copy">
                <div className="ex-stat-label">Players</div>
                <div className="ex-stat-value">
                  {server.playersOnline}/{server.playersMax}
                </div>
              </div>
              <Users size={34} strokeWidth={2} className="ex-stat-icon" />
            </button>

            <button
              type="button"
              className="ex-stat-widget"
              style={ramColor ? { background: ramColor } : undefined}
              onClick={() => onNavigate('taskmanager')}
              title={
                memUsedMb !== null
                  ? `Server process: ${memUsedMb} MB / ${server.memoryMb} MB allocated`
                  : `Allocated RAM: ${server.memoryMb} MB`
              }
            >
              <div className="ex-stat-copy">
                <div className="ex-stat-label">{server.memoryMb} MB RAM</div>
                <div className="ex-stat-value">
                  {server.status === 'online'
                    ? ramPct !== null
                      ? `${ramPct.toFixed(2)}%`
                      : '...'
                    : '—'}
                </div>
              </div>
              <MemoryStick size={34} strokeWidth={2} className="ex-stat-icon" />
            </button>

            <button
              type="button"
              className="ex-stat-widget"
              style={cpuColor ? { background: cpuColor } : undefined}
              onClick={() => onNavigate('taskmanager')}
              title="Open Task Manager"
            >
              <div className="ex-stat-copy">
                <div className="ex-stat-label">
                  {system ? `${system.cpuCores} CPU cores` : 'CPU'}
                </div>
                <div className="ex-stat-value">
                  {system ? `${cpuPct.toFixed(2)}%` : '—'}
                </div>
              </div>
              <Cpu size={34} strokeWidth={2} className="ex-stat-icon" />
            </button>

            <button
              type="button"
              className="ex-stat-widget"
              style={tpsColor ? { background: tpsColor } : undefined}
              onClick={() => onNavigate('taskmanager')}
              title={
                server.mspt !== null && server.status === 'online'
                  ? `Ticks Per Second (20 = 100% smooth) · MSPT: ${server.mspt.toFixed(1)} ms`
                  : 'Ticks Per Second (20 = 100% smooth gameplay)'
              }
            >
              <div className="ex-stat-copy">
                <div className="ex-stat-label">
                  {server.status === 'online' && tpsVal !== null
                    ? `TPS · ${tpsVal >= 19 ? 'Smooth' : tpsVal >= 15 ? 'Slight lag' : 'Lagging'}`
                    : 'Performance (TPS)'}
                </div>
                <div className="ex-stat-value">
                  {server.status === 'online'
                    ? tpsVal !== null
                      ? Number.isInteger(tpsVal)
                        ? String(tpsVal)
                        : tpsVal.toFixed(1)
                      : '...'
                    : '—'}
                </div>
              </div>
              <Gauge size={34} strokeWidth={2} className="ex-stat-icon" />
            </button>
          </div>
        );
      })()}

      {/* Address Info Bar */}
      <div className="ex-info-group">
        <div className="ex-info-tab">
          <Plug size={13} />
          Address
        </div>
        <div className="ex-info-bar">
          <span className="ex-info-value">{server.address}</span>
          <button className="btn-green" onClick={handleCopy}>
            {copied ? <Check size={14} /> : <Copy size={14} />}
            {copied ? 'Copied' : 'Copy'}
          </button>
        </div>
      </div>

      {/* Software Info Bar */}
      <div className="ex-info-group">
        <div className="ex-info-tab">
          <Cog size={13} />
          Software
        </div>
        <div className="ex-info-bar">
          <span className="ex-info-value">
            {SOFTWARE_LABELS[server.software]}
          </span>
          <button
            className="btn-green"
            onClick={() => onNavigate('software')}
            disabled={isRunning || isBusyState || !can('software')}
          >
            <Shuffle size={14} />
            Change
          </button>
        </div>
      </div>

      {/* Version Info Bar + Automatic Updates Strip */}
      <div className="ex-info-group">
        <div className="ex-info-tab">
          <Tag size={13} />
          Version
        </div>
        <div className="ex-info-bar" style={{ borderRadius: '0 3px 0 3px' }}>
          <span className="ex-info-value">
            {server.version}
            {!server.jarFile && (
              <span
                style={{
                  marginLeft: 10,
                  fontSize: 12,
                  color: '#fbbf24',
                  fontWeight: 600,
                }}
              >
                (Will download on start)
              </span>
            )}
          </span>
          <button
            className="btn-green"
            onClick={() => onNavigate('software')}
            disabled={isRunning || isBusyState || !can('software')}
          >
            <Shuffle size={14} />
            Change
          </button>
        </div>
        <div className="ex-sub-bar">
          <div className="ex-sub-bar-inner">
            <span>Automatic updates</span>
            <select
              value={server.autoUpdate}
              disabled={!can('options')}
              onChange={(e) =>
                handleAutoUpdateChange(
                  e.target.value as 'ask' | 'auto' | 'off'
                )
              }
            >
              <option value="ask">Ask</option>
              <option value="auto">On every start</option>
              <option value="off">Off</option>
            </select>
          </div>
          {server.availableBuild && (
            <div className="ex-sub-bar-inner">
              <span>
                New {SOFTWARE_LABELS[server.software]} build {server.availableBuild} for {server.version}
              </span>
              <button
                className="btn-green"
                disabled={isRunning || isBusyState || !can('software')}
                title={isRunning ? 'Stop the server to update' : undefined}
                onClick={() => void handleInstallUpdate()}
              >
                Update
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Bedrock Crossplay Connection Guide */}
      {server.bedrockCrossplay && (() => {
        const bedrockHost =
          server.publicDomain ||
          (server.lanAddress ?? server.address).split(':')[0];
        const bedrockPort = server.publicDomain
          ? server.bedrockPort ?? 19132
          : 19132;
        return (
          <div className="ex-info-group">
            <div className="ex-info-tab">
              <Smartphone size={13} />
              Bedrock Edition Crossplay (GeyserMC + Floodgate)
            </div>
            <div
              className="ex-info-bar"
              style={{
                flexDirection: 'column',
                alignItems: 'stretch',
                gap: 12,
              }}
            >
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  flexWrap: 'wrap',
                  gap: 10,
                }}
              >
                <div style={{ fontSize: 15, fontWeight: 700 }}>
                  Address:{' '}
                  <code style={{ color: '#4ade80' }}>{bedrockHost}</code>
                  &nbsp;&nbsp;·&nbsp;&nbsp;Bedrock Port (UDP):{' '}
                  <code style={{ color: '#4ade80' }}>{bedrockPort}</code>
                </div>
                <button
                  className="btn-green"
                  onClick={() => {
                    void navigator.clipboard?.writeText(
                      `${bedrockHost}:${bedrockPort}`
                    );
                    setCopied(true);
                    setTimeout(() => setCopied(false), 1500);
                  }}
                >
                  {copied ? <Check size={14} /> : <Copy size={14} />}
                  Copy Bedrock Address
                </button>
              </div>

              <div
                style={{
                  background: 'rgba(255,255,255,0.05)',
                  borderRadius: 6,
                  padding: '10px 13px',
                  fontSize: 13,
                  color: '#d1d5db',
                  lineHeight: 1.6,
                }}
              >
                <div style={{ fontWeight: 700, color: '#fff', marginBottom: 4 }}>
                  How to join from Minecraft Bedrock (Android / iOS / Windows / Consoles):
                </div>
                <ol style={{ paddingLeft: 18, margin: 0 }}>
                  <li>
                    Open <strong>Minecraft Bedrock Edition</strong> and tap{' '}
                    <strong>Play → Servers → Add Server</strong>.
                  </li>
                  <li>
                    Enter <strong>Server Address</strong>:{' '}
                    <code>{bedrockHost}</code> and <strong>Port</strong>:{' '}
                    <code>{bedrockPort}</code>.
                  </li>
                  <li>
                    Tap <strong>Save &amp; Join</strong> — no Java account is required
                    thanks to <strong>Floodgate</strong>! (Players on the same Wi-Fi
                    also see the server automatically under <strong>Friends / LAN Games</strong>.)
                  </li>
                </ol>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Memory & Java Info Bar */}
      <div className="ex-info-group">
        <div className="ex-info-tab">
          <SlidersHorizontal size={13} />
          Resources & Runtime
        </div>
        <div className="ex-info-bar">
          <span className="ex-info-value" style={{ fontSize: 15 }}>
            {server.memoryMb} MB RAM &nbsp;·&nbsp; Port {server.port}
            {server.requiredJava > 0 && (
              <> &nbsp;·&nbsp; Java {server.javaVersion ?? server.requiredJava}</>
            )}
          </span>
          <button
            className="btn-green"
            onClick={() => onNavigate('options')}
            disabled={!canOpen('options')}
          >
            <SlidersHorizontal size={14} />
            Options
          </button>
        </div>
        <div className="ex-sub-bar">
          <label className="ex-sub-bar-inner" style={{ cursor: 'pointer' }}>
            <span>Restart after a crash</span>
            <input
              type="checkbox"
              checked={Boolean(server.autoRestart)}
              disabled={!can('options')}
              onChange={(e) => void handleAutoRestartChange(e.target.checked)}
            />
          </label>
        </div>
      </div>

      {connectOpen && (
        <ConnectModal server={server} onClose={() => setConnectOpen(false)} />
      )}
      {slowOpen && <SlowServerModal server={server} onClose={() => setSlowOpen(false)} />}
      {eulaOpen && (
        <EulaModal
          server={server}
          onAccept={() => void handleAcceptEulaAndStart()}
          onClose={() => setEulaOpen(false)}
        />
      )}
    </div>
  );
}
