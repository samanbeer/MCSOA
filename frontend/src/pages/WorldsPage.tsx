import {
  Download,
  Globe,
  Loader2,
  RefreshCw,
  Trash2,
  Upload,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { api } from '../api';
import type { ServerView, WorldsData } from '../types';

interface WorldsPageProps {
  server: ServerView;
}

export function WorldsPage({ server }: WorldsPageProps) {
  const [data, setData] = useState<WorldsData | null>(null);
  const [loading, setLoading] = useState(true);
  const [seed, setSeed] = useState('');
  const [levelType, setLevelType] = useState('minecraft:normal');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const uploadRef = useRef<HTMLInputElement>(null);

  const isLocked = server.status !== 'offline' && server.status !== 'crashed';

  const load = async () => {
    setLoading(true);
    try {
      const res = await api.getWorlds(server.id);
      setData(res);
      setSeed(res.seed);
      setLevelType(res.levelType || 'minecraft:normal');
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, [server.id]);

  const handleRegenerate = async () => {
    if (
      !window.confirm(
        'This will permanently delete the current world and generate a fresh one on next start. Continue?'
      )
    ) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await api.regenerateWorld(server.id, seed, levelType);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      await api.uploadWorld(server.id, file);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
      e.target.value = '';
    }
  };

  const handleDelete = async (worldName: string) => {
    if (!window.confirm(`Delete world folder "${worldName}"?`)) return;
    setBusy(true);
    try {
      await api.deleteWorld(server.id, worldName);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="page-container">
      <div className="page-header">
        <h1 className="page-title">Worlds</h1>
        <div style={{ display: 'flex', gap: 8 }}>
          <input
            ref={uploadRef}
            type="file"
            accept=".zip,.tar.gz,.tgz"
            style={{ display: 'none' }}
            onChange={(e) => void handleUpload(e)}
          />
          <button
            className="btn-green"
            disabled={isLocked || busy}
            onClick={() => uploadRef.current?.click()}
          >
            <Upload size={14} /> Upload World (.zip / .tar.gz)
          </button>
          <button className="btn-outline" onClick={() => void load()}>
            <RefreshCw size={14} /> Refresh
          </button>
        </div>
      </div>

      {error && <div className="alert-error">{error}</div>}
      {isLocked && (
        <div
          style={{
            background: '#fffbeb',
            border: '1px solid #fde68a',
            color: '#92400e',
            padding: '10px 14px',
            borderRadius: 5,
            marginBottom: 16,
            fontSize: 13.5,
            fontWeight: 600,
          }}
        >
          Stop the server to upload, delete, or regenerate worlds.
        </div>
      )}

      {loading ? (
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <Loader2 size={18} className="spin" /> Loading worlds...
        </div>
      ) : (
        <>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginBottom: 24 }}>
            {data?.worlds.length ? (
              data.worlds.map((w) => (
                <div key={w.name} className="option-card">
                  <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                    <Globe size={22} color="#26b832" />
                    <div>
                      <div className="option-label">
                        {w.name}{' '}
                        <span
                          style={{
                            fontSize: 11.5,
                            background: '#eefbf0',
                            color: '#198a22',
                            padding: '2px 7px',
                            borderRadius: 999,
                            marginLeft: 6,
                          }}
                        >
                          {w.dimension}
                        </span>
                      </div>
                      <div className="option-desc">{w.sizeMb} MB</div>
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <a
                      className="btn-green"
                      style={{ textDecoration: 'none' }}
                      href={`/api/servers/${server.id}/worlds/${encodeURIComponent(w.name)}/download`}
                    >
                      <Download size={14} /> Download
                    </a>
                    <button
                      className="btn-danger"
                      disabled={isLocked || busy}
                      onClick={() => void handleDelete(w.name)}
                    >
                      <Trash2 size={14} /> Delete
                    </button>
                  </div>
                </div>
              ))
            ) : (
              <div className="option-card" style={{ color: '#5f6670' }}>
                No world generated yet. Start the server to generate a new world.
              </div>
            )}
          </div>

          <div className="options-section">
            <div className="options-section-title">
              <RefreshCw size={18} color="#26b832" />
              Generate New World
            </div>
            <div className="options-grid">
              <div className="option-card">
                <div>
                  <div className="option-label">Seed</div>
                  <div className="option-desc">Leave blank for random</div>
                </div>
                <input
                  className="option-input"
                  value={seed}
                  onChange={(e) => setSeed(e.target.value)}
                  placeholder="Random"
                />
              </div>
              <div className="option-card">
                <div>
                  <div className="option-label">World Type</div>
                  <div className="option-desc">Terrain generator</div>
                </div>
                <select
                  className="option-select"
                  value={levelType}
                  onChange={(e) => setLevelType(e.target.value)}
                >
                  <option value="minecraft:normal">Default</option>
                  <option value="minecraft:flat">Superflat</option>
                  <option value="minecraft:large_biomes">Large Biomes</option>
                  <option value="minecraft:amplified">Amplified</option>
                </select>
              </div>
            </div>
            <div style={{ marginTop: 14 }}>
              <button
                className="btn-danger"
                disabled={isLocked || busy}
                onClick={() => void handleRegenerate()}
              >
                {busy ? <Loader2 size={14} className="spin" /> : <RefreshCw size={14} />}
                Reset & Generate New World
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
