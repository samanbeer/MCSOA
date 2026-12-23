import {
  Check,
  Download,
  Layers,
  Loader2,
  Package,
  Search,
  Trash2,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { api } from '../api';
import type {
  InstalledContentItem,
  ModrinthHit,
  ServerView,
} from '../types';

interface ContentPageProps {
  server: ServerView;
}

export function ContentPage({ server }: ContentPageProps) {
  const [supported, setSupported] = useState(true);
  const [folder, setFolder] = useState<string | null>(null);
  const [loader, setLoader] = useState<string | null>(null);
  const [unsupportedMsg, setUnsupportedMsg] = useState<string | null>(null);
  const [installed, setInstalled] = useState<InstalledContentItem[]>([]);
  const [query, setQuery] = useState('');
  const [hits, setHits] = useState<ModrinthHit[]>([]);
  const [searching, setSearching] = useState(false);
  const [installingId, setInstallingId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadInstalled = async () => {
    try {
      const res = await api.getInstalledContent(server.id);
      setSupported(res.supported);
      setFolder(res.folder);
      setLoader(res.loader);
      setUnsupportedMsg(res.message ?? null);
      setInstalled(res.items);
      return res.supported;
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      return false;
    }
  };

  const runSearch = async (q: string) => {
    setSearching(true);
    setError(null);
    try {
      const res = await api.searchContent(server.id, q);
      setHits(res.hits);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSearching(false);
    }
  };

  useEffect(() => {
    void loadInstalled().then((ok) => {
      if (ok) void runSearch('');
    });
  }, [server.id, server.software, server.version]);

  const handleInstall = async (hit: ModrinthHit) => {
    setInstallingId(hit.projectId);
    setError(null);
    setNotice(null);
    try {
      const res = await api.installContent(server.id, hit.projectId);
      setNotice(`Installed ${res.filename} (${res.version}) — restart server to load.`);
      await loadInstalled();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setInstallingId(null);
    }
  };

  const handleDelete = async (filename: string) => {
    if (!window.confirm(`Remove "${filename}"?`)) return;
    try {
      await api.deleteContent(server.id, filename);
      await loadInstalled();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  if (!supported) {
    return (
      <div className="page-container">
        <div className="page-header">
          <h1 className="page-title">Content</h1>
        </div>
        <div
          style={{
            background: '#1c1e21',
            color: '#fff',
            borderRadius: 8,
            padding: 36,
            textAlign: 'center',
          }}
        >
          <Layers size={40} color="#26b832" style={{ marginBottom: 12 }} />
          <h2 style={{ fontSize: 20, fontWeight: 800, marginBottom: 8 }}>
            Plugins & Mods require Paper or Fabric
          </h2>
          <p style={{ color: '#9ca3af', fontSize: 14 }}>
            {unsupportedMsg}
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="page-container">
      <div className="page-header">
        <h1 className="page-title">
          Content ({loader === 'paper' ? 'Plugins' : 'Mods'})
        </h1>
        <span style={{ fontSize: 13, color: '#5f6670', fontWeight: 700 }}>
          Powered by Modrinth · Folder: /{folder}
        </span>
      </div>

      {error && <div className="alert-error">{error}</div>}
      {notice && (
        <div
          style={{
            background: '#eefbf0',
            border: '1px solid #86efac',
            color: '#166534',
            padding: '10px 14px',
            borderRadius: 5,
            fontSize: 13.5,
            fontWeight: 600,
            marginBottom: 14,
            display: 'flex',
            alignItems: 'center',
            gap: 8,
          }}
        >
          <Check size={16} /> {notice}
        </div>
      )}

      {/* Installed */}
      <div className="options-section">
        <div className="options-section-title">
          <Package size={18} color="#26b832" />
          Installed ({installed.length})
        </div>
        {installed.length === 0 ? (
          <div style={{ fontSize: 13.5, color: '#5f6670' }}>
            No {folder} installed yet. Search below to install with one click.
          </div>
        ) : (
          <div className="options-grid">
            {installed.map((item) => (
              <div key={item.filename} className="option-card">
                <div style={{ minWidth: 0 }}>
                  <div
                    className="option-label"
                    style={{
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {item.filename}
                  </div>
                  <div className="option-desc">{item.sizeKb} KB</div>
                </div>
                <button
                  className="btn-danger"
                  style={{ padding: '5px 9px' }}
                  onClick={() => void handleDelete(item.filename)}
                >
                  <Trash2 size={13} />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Modrinth Browser */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void runSearch(query);
        }}
        style={{ display: 'flex', gap: 8, marginBottom: 16 }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            flex: 1,
            background: '#f4f6f8',
            border: '1px solid #cfd5dc',
            borderRadius: 5,
            padding: '8px 12px',
          }}
        >
          <Search size={16} color="#5f6670" />
          <input
            style={{
              border: 'none',
              background: 'transparent',
              outline: 'none',
              width: '100%',
              fontSize: 14,
            }}
            placeholder={`Search Modrinth for ${loader} ${folder} (e.g. WorldEdit, EssentialsX, Lithium)...`}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        <button type="submit" className="btn-green" disabled={searching}>
          {searching ? <Loader2 size={15} className="spin" /> : <Search size={15} />}
          Search
        </button>
      </form>

      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fill, minmax(310px, 1fr))',
          gap: 12,
        }}
      >
        {hits.map((hit) => {
          const busy = installingId === hit.projectId;
          return (
            <div
              key={hit.projectId}
              className="option-card"
              style={{ alignItems: 'flex-start' }}
            >
              <div style={{ display: 'flex', gap: 12, flex: 1, minWidth: 0 }}>
                {hit.iconUrl ? (
                  <img
                    src={hit.iconUrl}
                    alt={hit.title}
                    width={44}
                    height={44}
                    style={{ borderRadius: 6, objectFit: 'cover', flexShrink: 0 }}
                  />
                ) : (
                  <div
                    style={{
                      width: 44,
                      height: 44,
                      borderRadius: 6,
                      background: '#1c1e21',
                      display: 'grid',
                      placeItems: 'center',
                      flexShrink: 0,
                    }}
                  >
                    <Package size={20} color="#26b832" />
                  </div>
                )}
                <div style={{ minWidth: 0 }}>
                  <div className="option-label">{hit.title}</div>
                  <div
                    className="option-desc"
                    style={{
                      display: '-webkit-box',
                      WebkitLineClamp: 2,
                      WebkitBoxOrient: 'vertical',
                      overflow: 'hidden',
                    }}
                  >
                    {hit.description}
                  </div>
                  <div style={{ fontSize: 11.5, color: '#6b7280', marginTop: 4 }}>
                    by {hit.author} · {(hit.downloads / 1000).toFixed(0)}k downloads
                  </div>
                </div>
              </div>
              <button
                className="btn-green"
                style={{ padding: '6px 10px', flexShrink: 0 }}
                disabled={busy}
                onClick={() => void handleInstall(hit)}
              >
                {busy ? (
                  <Loader2 size={14} className="spin" />
                ) : (
                  <Download size={14} />
                )}
                {busy ? '...' : 'Install'}
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}
