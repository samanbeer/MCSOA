import { Check, Download, Loader2, Search } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api } from '../api';
import type {
  ServerView,
  SoftwareId,
  SoftwareInfo,
  SoftwareVersion,
} from '../types';

interface SoftwarePageProps {
  server: ServerView;
  onServerUpdated: (server: ServerView) => void;
}

export function SoftwarePage({ server, onServerUpdated }: SoftwarePageProps) {
  const [catalog, setCatalog] = useState<SoftwareInfo[]>([]);
  const [selectedSoftware, setSelectedSoftware] = useState<SoftwareId>(
    server.software
  );
  const [includeSnapshots, setIncludeSnapshots] = useState(false);
  const [versions, setVersions] = useState<SoftwareVersion[]>([]);
  const [loadingVersions, setLoadingVersions] = useState(true);
  const [search, setSearch] = useState('');
  const [error, setError] = useState<string | null>(null);

  const locked =
    server.status === 'starting' ||
    server.status === 'online' ||
    server.status === 'stopping' ||
    server.status === 'installing';

  useEffect(() => {
    api
      .listSoftware()
      .then(setCatalog)
      .catch((err) => setError(err instanceof Error ? err.message : String(err)));
  }, []);

  useEffect(() => {
    let active = true;
    setLoadingVersions(true);
    setError(null);
    api
      .listSoftwareVersions(selectedSoftware, includeSnapshots)
      .then((list) => {
        if (active) setVersions(list);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : String(err));
      })
      .finally(() => {
        if (active) setLoadingVersions(false);
      });
    return () => {
      active = false;
    };
  }, [selectedSoftware, includeSnapshots]);

  const handleInstall = async (ver: string) => {
    setError(null);
    try {
      const updated = await api.installSoftware(server.id, selectedSoftware, ver);
      onServerUpdated(updated);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const filtered = versions.filter((v) =>
    v.version.toLowerCase().includes(search.trim().toLowerCase())
  );

  return (
    <div className="page-container">
      <div className="page-header">
        <h1 className="page-title">Software</h1>
        <span style={{ fontSize: 13.5, color: '#5f6670', fontWeight: 600 }}>
          Current: <strong>{server.software.toUpperCase()}</strong>{' '}
          {server.version}
        </span>
      </div>

      {error && <div className="alert-error">{error}</div>}

      {server.status === 'installing' && server.installProgress && (
        <div
          style={{
            background: '#1c1e21',
            color: '#fff',
            borderRadius: 6,
            padding: 16,
            marginBottom: 20,
          }}
        >
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              marginBottom: 8,
              fontSize: 14,
              fontWeight: 700,
            }}
          >
            <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Loader2 size={16} className="spin" color="#26b832" />
              {server.installProgress.message}
            </span>
            <span>{server.installProgress.percent}%</span>
          </div>
          <div className="progress-track">
            <div
              className="progress-fill"
              style={{ width: `${server.installProgress.percent}%` }}
            />
          </div>
        </div>
      )}

      {locked && server.status !== 'installing' && (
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
          Stop the server before switching software or Minecraft versions.
        </div>
      )}

      {/* Software Type Selector */}
      <div className="software-grid">
        {catalog.map((sw) => {
          const isSelected = selectedSoftware === sw.id;
          const isCurrent = server.software === sw.id;
          return (
            <button
              key={sw.id}
              className={`software-card ${isSelected ? 'selected' : ''}`}
              onClick={() => setSelectedSoftware(sw.id)}
            >
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  marginBottom: 8,
                }}
              >
                <span style={{ fontSize: 18, fontWeight: 800 }}>{sw.name}</span>
                <span
                  style={{
                    fontSize: 11,
                    fontWeight: 700,
                    padding: '3px 8px',
                    borderRadius: 999,
                    background: isCurrent ? '#26b832' : '#2d3138',
                    color: '#fff',
                  }}
                >
                  {isCurrent ? 'Active' : sw.badge}
                </span>
              </div>
              <p
                style={{
                  fontSize: 13,
                  color: '#b0b7c3',
                  lineHeight: 1.45,
                }}
              >
                {sw.description}
              </p>
            </button>
          );
        })}
      </div>

      {/* Version Filter Bar */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 12,
          marginBottom: 14,
          flexWrap: 'wrap',
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            background: '#f4f6f8',
            border: '1px solid #e2e6ea',
            borderRadius: 5,
            padding: '6px 12px',
            flex: '1 1 240px',
            maxWidth: 340,
          }}
        >
          <Search size={15} color="#5f6670" />
          <input
            style={{
              border: 'none',
              background: 'transparent',
              outline: 'none',
              width: '100%',
              fontSize: 13.5,
            }}
            placeholder="Filter versions (e.g. 1.21.4)..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>

        {(selectedSoftware === 'vanilla' || selectedSoftware === 'fabric') && (
          <label
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              fontSize: 13.5,
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            <input
              type="checkbox"
              checked={includeSnapshots}
              onChange={(e) => setIncludeSnapshots(e.target.checked)}
            />
            Show Snapshots / Pre-releases
          </label>
        )}
      </div>

      {/* Versions Grid */}
      {loadingVersions ? (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 10,
            padding: 32,
            color: '#5f6670',
            fontWeight: 600,
          }}
        >
          <Loader2 size={18} className="spin" /> Loading {selectedSoftware}{' '}
          versions...
        </div>
      ) : (
        <div className="version-list">
          {filtered.slice(0, 90).map((v) => {
            const installed =
              server.software === selectedSoftware &&
              server.version === v.version &&
              Boolean(server.jarFile);
            return (
              <div
                key={v.version}
                className={`version-row ${installed ? 'installed' : ''}`}
              >
                <div>
                  <div style={{ fontWeight: 700, fontSize: 14.5 }}>
                    {v.version}
                  </div>
                  {v.type !== 'release' && (
                    <span
                      style={{
                        fontSize: 11,
                        color: '#b45309',
                        fontWeight: 700,
                      }}
                    >
                      {v.type}
                    </span>
                  )}
                </div>

                {installed ? (
                  <span
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 4,
                      color: '#198a22',
                      fontWeight: 700,
                      fontSize: 12.5,
                    }}
                  >
                    <Check size={15} /> Installed
                  </span>
                ) : (
                  <button
                    className="btn-green"
                    style={{ padding: '5px 10px', fontSize: 12.5 }}
                    disabled={locked}
                    onClick={() => handleInstall(v.version)}
                  >
                    <Download size={13} />
                    Install
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
