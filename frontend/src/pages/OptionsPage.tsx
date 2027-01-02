import {
  Check,
  Cpu,
  HelpCircle,
  Loader2,
  Moon,
  Save,
  SlidersHorizontal,
  Zap,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { api } from '../api';
import type { ServerView } from '../types';

const DEFAULT_IDLE_MINUTES = 10;

interface OptionsPageProps {
  server: ServerView;
  maxHeapMb: number;
  onServerUpdated: (server: ServerView) => void;
}

const BOOL_OPTIONS: Array<{
  key: string;
  label: string;
  desc: string;
  invert?: boolean;
}> = [
  {
    key: 'online-mode',
    label: 'Cracked',
    desc: 'Allow offline / non-premium Minecraft accounts',
    invert: true,
  },
  {
    key: 'white-list',
    label: 'Whitelist',
    desc: 'Only allow whitelisted players to join',
  },
  { key: 'pvp', label: 'PvP', desc: 'Allow players to damage each other' },
  {
    key: 'enable-command-block',
    label: 'Command Blocks',
    desc: 'Enable command blocks in-game',
  },
  {
    key: 'allow-flight',
    label: 'Allow Flight',
    desc: 'Allow flying in Survival mode (useful for mods)',
  },
  {
    key: 'spawn-animals',
    label: 'Animals',
    desc: 'Spawn passive mobs in the world',
  },
  {
    key: 'spawn-monsters',
    label: 'Monsters',
    desc: 'Spawn hostile mobs at night / caves',
  },
  {
    key: 'spawn-npcs',
    label: 'Villagers',
    desc: 'Spawn villagers in villages',
  },
  {
    key: 'allow-nether',
    label: 'Nether',
    desc: 'Enable traveling to the Nether dimension',
  },
  {
    key: 'force-gamemode',
    label: 'Force Gamemode',
    desc: 'Reset players to default gamemode on join',
  },
  {
    key: 'hardcore',
    label: 'Hardcore',
    desc: 'Players are set to Spectator on death',
  },
];

export function OptionsPage({ server, maxHeapMb, onServerUpdated }: OptionsPageProps) {
  const [props, setProps] = useState<Record<string, string>>({});
  const [memoryMb, setMemoryMb] = useState(server.memoryMb);
  const [memoryAuto, setMemoryAuto] = useState(Boolean(server.memoryAuto));
  const [port, setPort] = useState(server.port);
  const usesJava = server.software !== 'pumpkin';
  const [jvmArgs, setJvmArgs] = useState(server.jvmArgs);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [optimizing, setOptimizing] = useState(false);
  const [showOptHelp, setShowOptHelp] = useState(false);
  const [optNotice, setOptNotice] = useState<string | null>(null);
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    api
      .getOptions(server.id)
      .then((res) => {
        if (!active) return;
        setProps(res.properties);
        setMemoryMb(res.jvm.memoryMb);
        setMemoryAuto(res.jvm.memoryAuto);
        setPort(res.jvm.port);
        setJvmArgs(res.jvm.jvmArgs);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : String(err));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [server.id]);

  const [idleMinutes, setIdleMinutes] = useState(server.idleStopMinutes ?? DEFAULT_IDLE_MINUTES);

  const saveSleep = async (patch: Parameters<typeof api.updateServer>[1]) => {
    setError(null);
    try {
      onServerUpdated(await api.updateServer(server.id, patch));
      setSavedAt(Date.now());
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleBoost = async () => {
    setError(null);
    try {
      onServerUpdated(await api.updateServer(server.id, { boost: !server.boost }));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const persist = async (
    nextProps?: Record<string, string>,
    nextJvm?: { memoryMb?: number; memoryAuto?: boolean; jvmArgs?: string; port?: number }
  ) => {
    setSaving(true);
    setError(null);
    try {
      const res = await api.saveOptions(server.id, {
        properties: nextProps,
        jvm: nextJvm,
      });
      setProps(res.properties);
      setMemoryMb(res.jvm.memoryMb);
      setMemoryAuto(res.jvm.memoryAuto);
      setPort(res.jvm.port);
      setJvmArgs(res.jvm.jvmArgs);
      setSavedAt(Date.now());
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  const setPropAndSave = (key: string, value: string) => {
    setProps((prev) => ({ ...prev, [key]: value }));
    void persist({ [key]: value });
  };

  const handleOptimizeChunks = async () => {
    setOptimizing(true);
    setError(null);
    setOptNotice(null);
    try {
      const res = await api.optimizeChunks(server.id);
      setProps(res.properties);
      setJvmArgs(res.jvm.jvmArgs);
      setSavedAt(Date.now());
      setOptNotice(
        `Applied! (Aikar G1GC flags, async chunk writes, compression=512${
          res.applied.paperPatched
            ? `, Paper worker-threads=${res.applied.workerThreads}, io-threads=${res.applied.ioThreads}`
            : ''
        }). Restart server to take effect.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setOptimizing(false);
    }
  };

  if (loading) {
    return (
      <div className="page-container">
        <div className="page-header">
          <h1 className="page-title">Options</h1>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <Loader2 size={18} className="spin" /> Loading options...
        </div>
      </div>
    );
  }

  return (
    <div className="page-container">
      <div className="page-header">
        <h1 className="page-title">Options</h1>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          {saving && (
            <span
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                fontSize: 13,
                color: '#5f6670',
                fontWeight: 600,
              }}
            >
              <Loader2 size={14} className="spin" /> Saving...
            </span>
          )}
          {!saving && savedAt && (
            <span
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 5,
                fontSize: 13,
                color: '#198a22',
                fontWeight: 700,
              }}
            >
              <Check size={15} /> Saved
            </span>
          )}
        </div>
      </div>

      {error && <div className="alert-error">{error}</div>}

      <div className="options-section">
        <div className="options-section-title">
          <Moon size={18} color="#26b832" />
          Start and Stop by Itself
        </div>
        <div className="options-grid">
          <div className="option-card">
            <div style={{ flex: 1, minWidth: 0 }}>
              <div className="option-label">Start when somebody joins</div>
              <div className="option-desc">
                {server.eulaAccepted
                  ? 'The sleeping server stays in the server list. Joining starts it, and the player joins again when it is ready. MCSOA has to keep running.'
                  : 'Start the server yourself once first, to accept the Minecraft EULA.'}
              </div>
              {server.wakeOnJoin && (
                <select
                  className="option-select"
                  style={{ marginTop: 8, width: '100%' }}
                  aria-label="Who can start the server by joining"
                  value={server.wakeFor ?? 'anyone'}
                  onChange={(e) => void saveSleep({ wakeFor: e.target.value as 'anyone' | 'known' })}
                >
                  <option value="anyone">Any player</option>
                  <option value="known">Only players who were here before</option>
                </select>
              )}
            </div>
            <button
              type="button"
              className={`toggle-switch ${server.wakeOnJoin ? 'on' : ''}`}
              aria-label="Start when somebody joins"
              aria-pressed={Boolean(server.wakeOnJoin)}
              disabled={!server.eulaAccepted && !server.wakeOnJoin}
              onClick={() => void saveSleep({ wakeOnJoin: !server.wakeOnJoin })}
            />
          </div>

          {server.wakeOnJoin && (
            <div className="option-card">
              <div style={{ flex: 1, minWidth: 0 }}>
                <div className="option-label">Waiting lobby</div>
                <div className="option-desc">
                  {server.lobbySupported
                    ? 'Players wait on a small parkour, see how the server is starting and move over by themselves. Needs Minecraft 1.20.5 or newer.'
                    : 'Not available on this device or for this Minecraft version. Players get a message to join again instead.'}
                </div>
                {server.lobbySupported && (
                  <select
                    className="option-select"
                    style={{ marginTop: 8, width: '100%' }}
                    aria-label="Waiting lobby"
                    value={server.lobby ?? 'auto'}
                    onChange={(e) =>
                      void saveSleep({ lobby: e.target.value as 'auto' | 'on' | 'off' })
                    }
                  >
                    <option value="auto">
                      Automatic{(server.lobby ?? 'auto') === 'auto' ? (server.lobbyOn ? ' (on for this device)' : ' (off, this device is too weak)') : ''}
                    </option>
                    <option value="on">On</option>
                    <option value="off">Off</option>
                  </select>
                )}
              </div>
            </div>
          )}

          <div className="option-card">
            <div style={{ flex: 1, minWidth: 0 }}>
              <div className="option-label">Stop when nobody plays</div>
              <div className="option-desc">
                Saves battery and memory when nobody is on the server. The world is saved first.
              </div>
              <label style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 8, fontSize: 13 }}>
                After
                <input
                  type="number"
                  className="option-input"
                  style={{ width: 76 }}
                  min={1}
                  max={1440}
                  value={idleMinutes}
                  onChange={(e) => setIdleMinutes(Number(e.target.value))}
                  onBlur={() => {
                    if (server.idleStopMinutes) void saveSleep({ idleStopMinutes: idleMinutes });
                  }}
                />
                minutes
              </label>
            </div>
            <button
              type="button"
              className={`toggle-switch ${server.idleStopMinutes ? 'on' : ''}`}
              aria-label="Stop when nobody plays"
              aria-pressed={Boolean(server.idleStopMinutes)}
              onClick={() =>
                void saveSleep({ idleStopMinutes: server.idleStopMinutes ? null : idleMinutes })
              }
            />
          </div>
        </div>
      </div>

      {/* Performance & JVM */}
      <div className="options-section">
        <div className="options-section-title">
          <Cpu size={18} color="#26b832" />
          {usesJava ? 'Performance & JVM' : 'Performance'}
        </div>
        <div className="options-grid">
          {usesJava && (
            <div className="option-card">
              <div style={{ flex: 1 }}>
                <div className="option-label">Memory (RAM): {memoryMb} MB</div>
                <div className="option-desc">
                  {memoryAuto
                    ? 'As much as this device can spare. Applies on the next start.'
                    : 'Set by hand. Applies on the next start.'}
                </div>
                <label style={{ display: 'flex', gap: 8, marginTop: 8, fontSize: 13, cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={memoryAuto}
                    onChange={(e) => void persist(undefined, { memoryAuto: e.target.checked })}
                  />
                  Automatic (recommended)
                </label>
                <input
                  type="range"
                  style={{ width: '100%', marginTop: 8 }}
                  min={512}
                  max={maxHeapMb}
                  disabled={memoryAuto}
                  step={256}
                  value={memoryMb}
                  onChange={(e) => setMemoryMb(Number(e.target.value))}
                  onMouseUp={() => void persist(undefined, { memoryMb })}
                  onTouchEnd={() => void persist(undefined, { memoryMb })}
                />
              </div>
            </div>
          )}

          <div className="option-card">
            <div>
              <div className="option-label">Server Port</div>
              <div className="option-desc">Default Minecraft port is 25565</div>
            </div>
            <input
              type="number"
              className="option-input"
              style={{ width: 110 }}
              min={1024}
              max={65535}
              value={port}
              onChange={(e) => setPort(Number(e.target.value))}
              onBlur={() => void persist(undefined, { port })}
            />
          </div>

          {(server.software === 'fabric' || server.software === 'neoforge') && (
            <div className="option-card full-width">
              <div style={{ flex: 1 }}>
                <div className="option-label">Speed Boost</div>
                <div className="option-desc">
                  Adds Lithium, FerriteCore and ServerCore and sets them up. Mobs far from players are
                  calculated less often, so farms far away may run slower. Applies on the next start.
                </div>
              </div>
              <button
                type="button"
                className={`toggle-switch ${server.boost ? 'on' : ''}`}
                aria-label="Speed boost"
                aria-pressed={Boolean(server.boost)}
                onClick={() => void handleBoost()}
              />
            </div>
          )}

          {usesJava && (
            <div className="option-card full-width" style={{ flexDirection: 'column', alignItems: 'stretch' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
                <div style={{ flex: 1 }}>
                  <div className="option-label" style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                    <Zap size={16} color="#26b832" />
                    Fast Chunk Loading Optimization
                    <button
                      type="button"
                      onClick={() => setShowOptHelp((v) => !v)}
                      title="What does this optimization do?"
                      aria-label="Explain Fast Chunk Loading Optimization"
                      style={{
                        background: showOptHelp ? '#eefbf0' : '#f1f4f8',
                        border: '1px solid #d0d7e2',
                        borderRadius: '50%',
                        width: 22,
                        height: 22,
                        display: 'inline-grid',
                        placeItems: 'center',
                        color: showOptHelp ? '#198a22' : '#5d6673',
                        padding: 0,
                      }}
                    >
                      <HelpCircle size={14} />
                    </button>
                  </div>
                  <div className="option-desc">
                    Boosts chunk generation & loading speed when flying fast (recommended on both phones & PCs).
                  </div>
                </div>
                <button
                  type="button"
                  className="btn-green"
                  onClick={() => void handleOptimizeChunks()}
                  disabled={optimizing}
                >
                  {optimizing ? <Loader2 size={14} className="spin" /> : <Zap size={14} />}
                  {optimizing ? 'Applying...' : 'Apply Optimization'}
                </button>
              </div>

              {showOptHelp && (
                <div
                  style={{
                    marginTop: 10,
                    padding: '12px 14px',
                    background: '#171a20',
                    color: '#e5e7eb',
                    borderRadius: 7,
                    fontSize: 12.5,
                    lineHeight: 1.6,
                    border: '1px solid rgba(38, 184, 50, 0.35)',
                  }}
                >
                  <div style={{ fontWeight: 700, color: '#4ade80', marginBottom: 6 }}>
                    What this optimization changes:
                  </div>
                  <ul style={{ paddingLeft: 18, margin: 0, display: 'flex', flexDirection: 'column', gap: 4 }}>
                    <li>
                      <strong>Async chunk writes (<code>sync-chunk-writes=false</code>)</strong>: Stops forcing a blocking disk <code>fsync()</code> on every chunk save, greatly speeding up world I/O on SSDs and phone flash storage.
                    </li>
                    <li>
                      <strong>Packet compression (<code>network-compression-threshold=512</code>)</strong>: Cuts CPU overhead when streaming many chunks over LAN/Wi-Fi.
                    </li>
                    <li>
                      <strong>Paper chunk worker &amp; I/O threads (<code>config/paper-global.yml</code>)</strong>: Uses more CPU cores for parallel chunk generation/loading and lifts per-player chunk generation/send throttling during fast flight.
                    </li>
                    <li>
                      <strong>Aikar&apos;s G1GC JVM flags</strong>: Tunes Java garbage collection to prevent micro-stutters during heavy chunk allocation bursts.
                    </li>
                  </ul>
                  <div style={{ marginTop: 8, color: '#9ca3af', fontSize: 12 }}>
                    A server restart is required for all changes to take effect. Tip: For zero generation lag in unexplored areas, you can also install the <strong>Chunky</strong> plugin from the Content tab to pre-generate your world.
                  </div>
                </div>
              )}

              {optNotice && (
                <div
                  style={{
                    marginTop: 8,
                    padding: '8px 12px',
                    background: '#eefbf0',
                    border: '1px solid #86efac',
                    color: '#166534',
                    borderRadius: 6,
                    fontSize: 12.5,
                    fontWeight: 600,
                  }}
                >
                  {optNotice}
                </div>
              )}
            </div>
          )}

          {usesJava && (
            <div className="option-card full-width">
              <div style={{ flex: 1 }}>
                <div className="option-label">Custom JVM Flags</div>
                <div className="option-desc">
                  Optional extra flags (e.g. -XX:+UseG1GC)
                </div>
              </div>
              <input
                className="option-input wide"
                value={jvmArgs}
                placeholder="-XX:+UseG1GC"
                onChange={(e) => setJvmArgs(e.target.value)}
              />
              <button
                className="btn-green"
                onClick={() => void persist(undefined, { port, jvmArgs })}
              >
                <Save size={14} /> Save
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Server Properties */}
      <div className="options-section">
        <div className="options-section-title">
          <SlidersHorizontal size={18} color="#26b832" />
          Minecraft Server Options (server.properties)
        </div>

        <div className="options-grid">
          <div className="option-card full-width">
            <div style={{ flex: 1 }}>
              <div className="option-label">MOTD (Server Description)</div>
              <div className="option-desc">
                Shown in the Minecraft multiplayer server list
              </div>
            </div>
            <input
              className="option-input wide"
              value={props.motd ?? ''}
              onChange={(e) =>
                setProps((p) => ({ ...p, motd: e.target.value }))
              }
              onBlur={(e) => void persist({ motd: e.target.value })}
            />
          </div>

          <div className="option-card">
            <div>
              <div className="option-label">Slots</div>
              <div className="option-desc">Maximum concurrent players</div>
            </div>
            <input
              type="number"
              className="option-input"
              style={{ width: 96 }}
              min={1}
              max={1000}
              value={props['max-players'] ?? '20'}
              onChange={(e) =>
                setProps((p) => ({ ...p, 'max-players': e.target.value }))
              }
              onBlur={(e) => void persist({ 'max-players': e.target.value })}
            />
          </div>

          <div className="option-card">
            <div>
              <div className="option-label">Gamemode</div>
              <div className="option-desc">Default gamemode for new players</div>
            </div>
            <select
              className="option-select"
              value={props.gamemode ?? 'survival'}
              onChange={(e) => setPropAndSave('gamemode', e.target.value)}
            >
              <option value="survival">Survival</option>
              <option value="creative">Creative</option>
              <option value="adventure">Adventure</option>
              <option value="spectator">Spectator</option>
            </select>
          </div>

          <div className="option-card">
            <div>
              <div className="option-label">Difficulty</div>
              <div className="option-desc">World difficulty level</div>
            </div>
            <select
              className="option-select"
              value={props.difficulty ?? 'easy'}
              onChange={(e) => setPropAndSave('difficulty', e.target.value)}
            >
              <option value="peaceful">Peaceful</option>
              <option value="easy">Easy</option>
              <option value="normal">Normal</option>
              <option value="hard">Hard</option>
            </select>
          </div>

          <div className="option-card">
            <div>
              <div className="option-label">View Distance</div>
              <div className="option-desc">Chunks visible to players (3-32)</div>
            </div>
            <input
              type="number"
              className="option-input"
              style={{ width: 96 }}
              min={3}
              max={32}
              value={props['view-distance'] ?? '10'}
              onChange={(e) =>
                setProps((p) => ({ ...p, 'view-distance': e.target.value }))
              }
              onBlur={(e) => void persist({ 'view-distance': e.target.value })}
            />
          </div>

          <div className="option-card">
            <div>
              <div className="option-label">Simulation Distance</div>
              <div className="option-desc">Active ticking chunks (3-32)</div>
            </div>
            <input
              type="number"
              className="option-input"
              style={{ width: 96 }}
              min={3}
              max={32}
              value={props['simulation-distance'] ?? '8'}
              onChange={(e) =>
                setProps((p) => ({
                  ...p,
                  'simulation-distance': e.target.value,
                }))
              }
              onBlur={(e) =>
                void persist({ 'simulation-distance': e.target.value })
              }
            />
          </div>

          <div className="option-card">
            <div>
              <div className="option-label">World Seed</div>
              <div className="option-desc">Leave blank for random seed</div>
            </div>
            <input
              className="option-input"
              style={{ width: 170 }}
              value={props['level-seed'] ?? ''}
              placeholder="Random"
              onChange={(e) =>
                setProps((p) => ({ ...p, 'level-seed': e.target.value }))
              }
              onBlur={(e) => void persist({ 'level-seed': e.target.value })}
            />
          </div>

          {BOOL_OPTIONS.map((opt) => {
            const rawTrue = (props[opt.key] ?? 'false') === 'true';
            const displayOn = opt.invert ? !rawTrue : rawTrue;
            return (
              <div key={opt.key} className="option-card">
                <div>
                  <div className="option-label">{opt.label}</div>
                  <div className="option-desc">{opt.desc}</div>
                </div>
                <button
                  type="button"
                  className={`toggle-switch ${displayOn ? 'on' : ''}`}
                  aria-pressed={displayOn}
                  onClick={() => {
                    const nextDisplay = !displayOn;
                    const nextRaw = opt.invert ? !nextDisplay : nextDisplay;
                    setPropAndSave(opt.key, nextRaw ? 'true' : 'false');
                  }}
                />
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
