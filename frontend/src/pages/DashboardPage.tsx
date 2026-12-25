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
import { api } from '../api';
import { ConnectModal } from '../components/ConnectModal';
import { EulaModal } from '../components/EulaModal';
import type { NavTab, ServerView, SystemStats } from '../types';

interface DashboardPageProps {
  server: ServerView;
  system: SystemStats | null;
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
  system,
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

      {server.installProgress && (() => {
        const prog = server.installProgress;
        const stage = prog.stage;
        const pct = Math.max(0, Math.min(100, prog.percent));
        const isModpackStage =
          stage === 'archive' || stage === 'overrides' || stage === 'mods' || stage === 'scan';
        const steps = [
          { key: 'archive', label: '1. Archive' },
          { key: 'mods', label: '2. Mods' },
          { key: 'scan', label: '3. Scan & Config' },
          { key: 'software', label: '4. Mod Loader' },
        ];
        const rank =
          stage === 'archive'
            ? 0
            : stage === 'overrides' || stage === 'mods'
            ? 1
            : stage === 'scan'
            ? 2
            : 3;

        return (
          <div
            style={{
              background: '#181b20',
              color: '#ffffff',
              borderRadius: 8,
              padding: '14px 16px',
              marginTop: 12,
              border: '1px solid rgba(38,184,50,0.35)',
            }}
          >
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 10,
                marginBottom: 8,
              }}
            >
              <span
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  fontSize: 13.5,
                  fontWeight: 700,
                  minWidth: 0,
                }}
              >
                <Loader2 size={15} className="spin" color="#26b832" style={{ flexShrink: 0 }} />
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {prog.message}
                </span>
              </span>
              <span style={{ fontSize: 15, fontWeight: 800, color: '#4ade80', flexShrink: 0 }}>
                {pct}%
              </span>
            </div>

            <div className="progress-track" style={{ height: 9, borderRadius: 999, overflow: 'hidden', margin: 0 }}>
              <div
                className="progress-fill"
                style={{ width: `${pct}%`, transition: 'width 200ms ease' }}
              />
            </div>

            {isModpackStage && (
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(4, minmax(0, 1fr))',
                  gap: 6,
                  marginTop: 10,
                }}
              >
                {steps.map((st, idx) => {
                  const done = idx < rank;
                  const active = idx === rank;
                  return (
                    <div
                      key={st.key}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: 5,
                        padding: '5px 6px',
                        borderRadius: 5,
                        fontSize: 11.5,
                        fontWeight: 700,
                        background: done
                          ? 'rgba(38,184,50,0.2)'
                          : active
                          ? 'rgba(14,165,233,0.2)'
                          : 'rgba(255,255,255,0.05)',
                        color: done ? '#4ade80' : active ? '#38bdf8' : '#9ca3af',
                      }}
                    >
                      {done ? <Check size={12} /> : active ? <Loader2 size={12} className="spin" /> : null}
                      <span>{st.label}</span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        );
      })()}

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
                  ? `MSPT: ${server.mspt.toFixed(1)} ms`
                  : 'Server TPS'
              }
            >
              <div className="ex-stat-copy">
                <div className="ex-stat-label">TPS</div>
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
