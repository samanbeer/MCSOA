import {
  Activity,
  AlertTriangle,
  Check,
  Cog,
  Copy,
  Globe,
  Loader2,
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
import { api } from '../api';
import { ConnectModal } from '../components/ConnectModal';
import { EulaModal } from '../components/EulaModal';
import type { NavTab, ServerView } from '../types';

interface DashboardPageProps {
  server: ServerView;
  onNavigate: (tab: NavTab) => void;
  onServerUpdated: (server: ServerView) => void;
}

const SOFTWARE_LABELS: Record<string, string> = {
  vanilla: 'Vanilla',
  paper: 'Paper',
  fabric: 'Fabric',
  forge: 'Forge',
};

export function DashboardPage({
  server,
  onNavigate,
  onServerUpdated,
}: DashboardPageProps) {
  const [connectOpen, setConnectOpen] = useState(false);
  const [eulaOpen, setEulaOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [fixingCrash, setFixingCrash] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isRunning = server.status === 'online' || server.status === 'starting';
  const isBusyState =
    server.status === 'installing' || server.status === 'stopping';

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
            disabled={fixingCrash}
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
          {!server.publicDomain && (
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
        {!server.publicDomain && (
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

      <div className={`status-banner ${server.status}`}>
        {renderStatusText()}
      </div>

      {server.installProgress && (
        <div className="progress-track">
          <div
            className="progress-fill"
            style={{ width: `${server.installProgress.percent}%` }}
          />
        </div>
      )}

      {/* Power Controls */}
      <div className="power-actions">
        {!isRunning ? (
          <button
            className="btn-start-big"
            onClick={handleStart}
            disabled={busy || isBusyState}
          >
            <Power size={24} strokeWidth={2.8} />
            Start
          </button>
        ) : (
          <>
            <button
              className="btn-stop-big"
              onClick={handleStop}
              disabled={busy}
            >
              <Square size={18} fill="currentColor" />
              Stop
            </button>
            <button
              className="btn-restart-big"
              onClick={handleRestart}
              disabled={busy}
            >
              <RotateCw size={18} />
              Restart
            </button>
          </>
        )}
      </div>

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

      {/* Online Players Info Bar */}
      <div className="ex-info-group">
        <div className="ex-info-tab">
          <Users size={13} />
          Online Players
        </div>
        <div className="ex-info-bar" style={{ flexWrap: 'wrap', gap: 8 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <span className="ex-info-value">
              {server.playersOnline} / {server.playersMax}
            </span>
            {server.status === 'online' ? (
              server.playerNames.length > 0 ? (
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                  {server.playerNames.map((name) => (
                    <span
                      key={name}
                      style={{
                        fontSize: 12,
                        fontWeight: 700,
                        padding: '2px 8px',
                        borderRadius: 4,
                        background: 'rgba(38, 184, 50, 0.18)',
                        color: '#4ade80',
                      }}
                    >
                      {name}
                    </span>
                  ))}
                </div>
              ) : (
                <span style={{ fontSize: 12.5, color: '#9ca3af', fontWeight: 500 }}>
                  No players online
                </span>
              )
            ) : (
              <span style={{ fontSize: 12.5, color: '#9ca3af', fontWeight: 500 }}>
                Server offline
              </span>
            )}
          </div>
          <button className="btn-green" onClick={() => onNavigate('players')}>
            <Users size={14} />
            Players
          </button>
        </div>
      </div>

      {/* Performance (TPS) Info Bar */}
      <div className="ex-info-group">
        <div className="ex-info-tab">
          <Activity size={13} />
          Performance (TPS)
        </div>
        <div className="ex-info-bar" style={{ flexWrap: 'wrap', gap: 8 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <span
              className="ex-info-value"
              style={{
                color:
                  server.status !== 'online' || server.tps === null
                    ? undefined
                    : server.tps >= 18
                    ? '#4ade80'
                    : server.tps >= 15
                    ? '#fbbf24'
                    : '#f87171',
              }}
            >
              {server.status === 'online'
                ? server.tps !== null
                  ? `${server.tps.toFixed(1)} TPS`
                  : 'Measuring...'
                : 'Offline'}
            </span>
            {server.status === 'online' && server.mspt !== null && (
              <span style={{ fontSize: 12.5, color: '#9ca3af', fontWeight: 600 }}>
                ({server.mspt.toFixed(1)} ms MSPT)
              </span>
            )}
          </div>
          <button className="btn-green" onClick={() => onNavigate('taskmanager')}>
            <Activity size={14} />
            Task Manager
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
            {SOFTWARE_LABELS[server.software] ?? server.software}
          </span>
          <button
            className="btn-green"
            onClick={() => onNavigate('software')}
            disabled={isRunning || isBusyState}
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
            disabled={isRunning || isBusyState}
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
              onChange={(e) =>
                handleAutoUpdateChange(
                  e.target.value as 'ask' | 'auto' | 'off'
                )
              }
            >
              <option value="ask">Ask</option>
              <option value="auto">Auto</option>
              <option value="off">Off</option>
            </select>
          </div>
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
            {server.memoryMb} MB RAM &nbsp;·&nbsp; Port {server.port} &nbsp;·&nbsp;
            Java {server.javaVersion ?? server.requiredJava}
          </span>
          <button className="btn-green" onClick={() => onNavigate('options')}>
            <SlidersHorizontal size={14} />
            Options
          </button>
        </div>
      </div>

      {connectOpen && (
        <ConnectModal server={server} onClose={() => setConnectOpen(false)} />
      )}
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
