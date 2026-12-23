import { Check, Cpu, Loader2, Save, SlidersHorizontal } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api } from '../api';
import type { ServerView } from '../types';

interface OptionsPageProps {
  server: ServerView;
  maxMemoryMb: number;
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

export function OptionsPage({ server, maxMemoryMb }: OptionsPageProps) {
  const [props, setProps] = useState<Record<string, string>>({});
  const [memoryMb, setMemoryMb] = useState(server.memoryMb);
  const [port, setPort] = useState(server.port);
  const [jvmArgs, setJvmArgs] = useState(server.jvmArgs);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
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

  const persist = async (
    nextProps?: Record<string, string>,
    nextJvm?: { memoryMb?: number; jvmArgs?: string; port?: number }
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

      {/* Performance & JVM */}
      <div className="options-section">
        <div className="options-section-title">
          <Cpu size={18} color="#26b832" />
          Performance & JVM
        </div>
        <div className="options-grid">
          <div className="option-card">
            <div style={{ flex: 1 }}>
              <div className="option-label">Memory (RAM): {memoryMb} MB</div>
              <div className="option-desc">
                Allocated max heap (-Xmx). Restart required.
              </div>
              <input
                type="range"
                style={{ width: '100%', marginTop: 8 }}
                min={512}
                max={Math.max(2048, Math.min(16384, maxMemoryMb - 512))}
                step={256}
                value={memoryMb}
                onChange={(e) => setMemoryMb(Number(e.target.value))}
                onMouseUp={() => void persist(undefined, { memoryMb })}
                onTouchEnd={() => void persist(undefined, { memoryMb })}
              />
            </div>
          </div>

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

          <div className="option-card full-width">
            <div style={{ flex: 1 }}>
              <div className="option-label">Custom JVM Flags</div>
              <div className="option-desc">
                Optional extra flags (e.g. -XX:+UseG1GC)
              </div>
            </div>
            <input
              className="option-input"
              style={{ width: 320, maxWidth: '55%' }}
              value={jvmArgs}
              placeholder="-XX:+UseG1GC"
              onChange={(e) => setJvmArgs(e.target.value)}
            />
            <button
              className="btn-green"
              onClick={() => void persist(undefined, { memoryMb, port, jvmArgs })}
            >
              <Save size={14} /> Save
            </button>
          </div>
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
              className="option-input"
              style={{ width: 380, maxWidth: '60%' }}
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
