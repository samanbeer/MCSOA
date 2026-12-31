import { Check, Download, Loader2, Search } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api } from '../../api';
import type { ServerView, SoftwareId, SoftwareVersion } from '../../types';

interface VersionListProps {
  server: ServerView;
  software: SoftwareId;
  locked: boolean;
  onInstall: (version: string) => void;
  onError: (message: string | null) => void;
}

export function VersionList({ server, software, locked, onInstall, onError }: VersionListProps) {
  const [includeSnapshots, setIncludeSnapshots] = useState(false);
  const [versions, setVersions] = useState<SoftwareVersion[]>([]);
  const [loadingVersions, setLoadingVersions] = useState(true);
  const [search, setSearch] = useState('');

  useEffect(() => {
    let active = true;
    setLoadingVersions(true);
    onError(null);
    api
      .listSoftwareVersions(software, includeSnapshots)
      .then((list) => {
        if (active) setVersions(list);
      })
      .catch((err) => {
        if (active) onError(err instanceof Error ? err.message : String(err));
      })
      .finally(() => {
        if (active) setLoadingVersions(false);
      });
    return () => {
      active = false;
    };
  }, [software, includeSnapshots, onError]);

  const filtered = versions.filter((v) =>
    v.version.toLowerCase().includes(search.trim().toLowerCase())
  );

  return (
    <>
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
            background: '#fff',
            border: '1px solid #d0d7e2',
            borderRadius: 7,
            padding: '7px 12px',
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
            placeholder="Filter versions (e.g. 1.20.1)..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>

        {(software === 'vanilla' || software === 'fabric') && (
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
          <Loader2 size={18} className="spin" /> Loading {software}{' '}
          versions...
        </div>
      ) : (
        <div className="version-list">
          {filtered.slice(0, 90).map((v) => {
            const installed =
              server.software === software &&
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
                    onClick={() => onInstall(v.version)}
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
    </>
  );
}
