import {
  Boxes,
  Check,
  Download,
  KeyRound,
  Loader2,
  Package,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { api } from '../api';
import type {
  ContentHit,
  InstalledContentItem,
  ServerView,
} from '../types';

interface ContentPageProps {
  server: ServerView;
}

export function ContentPage({ server }: ContentPageProps) {
  const [supported, setSupported] = useState(true);
  const [folder, setFolder] = useState<string | null>(null);
  const [loader, setLoader] = useState<string | null>(null);
  const [defaultKind, setDefaultKind] = useState<'plugin' | 'mod'>('plugin');
  const [hasCfKey, setHasCfKey] = useState(false);
  const [cfKeyInput, setCfKeyInput] = useState('');
  const [savingKey, setSavingKey] = useState(false);

  const [kind, setKind] = useState<'plugin' | 'mod' | 'modpack'>('plugin');
  const [source, setSource] = useState<'modrinth' | 'curseforge'>('modrinth');
  const [needsApiKey, setNeedsApiKey] = useState(false);
  const [apiKeyMsg, setApiKeyMsg] = useState<string | null>(null);

  const [installed, setInstalled] = useState<InstalledContentItem[]>([]);
  const [query, setQuery] = useState('');
  const [hits, setHits] = useState<ContentHit[]>([]);
  const [searching, setSearching] = useState(false);
  const [installingId, setInstallingId] = useState<string | null>(null);
  const [uploadingPack, setUploadingPack] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const packInputRef = useRef<HTMLInputElement>(null);

  const loadInstalled = async () => {
    try {
      const res = await api.getInstalledContent(server.id);
      setSupported(res.supported);
      setFolder(res.folder);
      setLoader(res.loader);
      setDefaultKind(res.defaultKind);
      setHasCfKey(res.hasCurseForgeKey);
      setInstalled(res.items);
      const initialKind = res.supported ? res.defaultKind : 'modpack';
      setKind(initialKind);
      return initialKind;
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      return 'modpack' as const;
    }
  };

  const runSearch = async (
    q: string,
    src: 'modrinth' | 'curseforge',
    k: 'plugin' | 'mod' | 'modpack'
  ) => {
    setSearching(true);
    setError(null);
    setNeedsApiKey(false);
    setApiKeyMsg(null);
    try {
      const res = await api.searchContent(server.id, q, src, k);
      setHits(res.hits);
      if (res.needsApiKey) {
        setNeedsApiKey(true);
        setApiKeyMsg(res.message ?? 'CurseForge API key required.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSearching(false);
    }
  };

  useEffect(() => {
    void loadInstalled().then((initialKind) => {
      void runSearch('', source, initialKind);
    });
  }, [server.id, server.software, server.version]);

  const switchKind = (nextKind: 'plugin' | 'mod' | 'modpack') => {
    setKind(nextKind);
    void runSearch(query, source, nextKind);
  };

  const switchSource = (nextSource: 'modrinth' | 'curseforge') => {
    setSource(nextSource);
    void runSearch(query, nextSource, kind);
  };

  const handleSaveCfKey = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cfKeyInput.trim()) return;
    setSavingKey(true);
    setError(null);
    try {
      const res = await api.saveCurseForgeKey(server.id, cfKeyInput.trim());
      setHasCfKey(res.hasCurseForgeKey);
      setCfKeyInput('');
      setNeedsApiKey(false);
      void runSearch(query, 'curseforge', kind);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSavingKey(false);
    }
  };

  const handleInstall = async (hit: ContentHit) => {
    setInstallingId(hit.projectId);
    setError(null);
    setNotice(null);
    try {
      const res = await api.installContent(
        server.id,
        hit.projectId,
        hit.source,
        hit.kind
      );
      setNotice(
        res.note
          ? `${res.note} (${res.installedFiles ?? 0} files installed) — restart server to load.`
          : `Installed ${res.filename} (${res.version}) — restart server to load.`
      );
      await loadInstalled();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setInstallingId(null);
    }
  };

  const handleUploadModpack = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingPack(true);
    setError(null);
    setNotice(null);
    try {
      const res = await api.uploadModpackZip(server.id, file);
      setNotice(
        `${res.note ?? `Extracted ${res.filename}`} (${res.installedFiles} mods). Restart server to load.`
      );
      await loadInstalled();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setUploadingPack(false);
      e.target.value = '';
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

  return (
    <div className="page-container">
      <div className="page-header">
        <h1 className="page-title">Content</h1>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <input
            ref={packInputRef}
            type="file"
            accept=".zip,.mrpack"
            style={{ display: 'none' }}
            onChange={(e) => void handleUploadModpack(e)}
          />
          <button
            className="btn-green"
            disabled={uploadingPack}
            onClick={() => packInputRef.current?.click()}
            title="Upload a CurseForge Server Pack ZIP, CurseForge manifest ZIP, or Modrinth .mrpack"
          >
            {uploadingPack ? (
              <Loader2 size={15} className="spin" />
            ) : (
              <Upload size={15} />
            )}
            {uploadingPack ? 'Installing Modpack...' : 'Upload Modpack (.zip / .mrpack)'}
          </button>
        </div>
      </div>

      {error && <div className="alert-error">{error}</div>}
      {notice && (
        <div
          style={{
            background: '#eefbf0',
            border: '1px solid #86efac',
            color: '#166534',
            padding: '10px 14px',
            borderRadius: 7,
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

      {/* Installed Plugins/Mods */}
      {supported && (
        <div className="options-section">
          <div className="options-section-title">
            <Package size={18} color="#26b832" />
            Installed in /{folder} ({installed.length})
          </div>
          {installed.length === 0 ? (
            <div style={{ fontSize: 13.5, color: '#5f6670' }}>
              No {folder} installed yet. Search Modrinth or CurseForge below, or upload a modpack ZIP.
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
      )}

      {/* Category + Source Switcher */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 10,
          marginBottom: 14,
          flexWrap: 'wrap',
        }}
      >
        <div style={{ display: 'flex', gap: 8 }}>
          {supported && (
            <button
              className={kind !== 'modpack' ? 'btn-green' : 'btn-dark'}
              onClick={() => switchKind(defaultKind)}
            >
              <Package size={15} />
              {loader === 'paper' ? 'Plugins' : `Mods (${loader})`}
            </button>
          )}
          <button
            className={kind === 'modpack' ? 'btn-green' : 'btn-dark'}
            onClick={() => switchKind('modpack')}
          >
            <Boxes size={15} />
            Modpacks
          </button>
        </div>

        <div style={{ display: 'flex', gap: 8 }}>
          <button
            className={source === 'modrinth' ? 'btn-green' : 'btn-outline'}
            onClick={() => switchSource('modrinth')}
          >
            Modrinth
          </button>
          <button
            className={source === 'curseforge' ? 'btn-green' : 'btn-outline'}
            onClick={() => switchSource('curseforge')}
          >
            CurseForge {hasCfKey ? '✓' : ''}
          </button>
        </div>
      </div>

      {/* CurseForge API Key Prompt */}
      {source === 'curseforge' && needsApiKey && (
        <form
          onSubmit={handleSaveCfKey}
          className="options-section"
          style={{ borderColor: 'rgba(38, 184, 50, 0.4)' }}
        >
          <div className="options-section-title">
            <KeyRound size={17} color="#26b832" />
            Connect CurseForge API Key
          </div>
          <p style={{ fontSize: 13.5, color: '#5f6670', marginBottom: 12 }}>
            {apiKeyMsg}
          </p>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <input
              type="password"
              className="option-input"
              style={{ flex: '1 1 260px' }}
              placeholder="Paste CurseForge API key ($2a$10$...)"
              value={cfKeyInput}
              onChange={(e) => setCfKeyInput(e.target.value)}
              required
            />
            <button type="submit" className="btn-green" disabled={savingKey}>
              {savingKey ? <Loader2 size={14} className="spin" /> : <KeyRound size={14} />}
              Save Key
            </button>
          </div>
        </form>
      )}

      {/* Search Bar */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void runSearch(query, source, kind);
        }}
        style={{ display: 'flex', gap: 8, marginBottom: 16 }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            flex: 1,
            background: '#fff',
            border: '1px solid #d0d7e2',
            borderRadius: 7,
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
            placeholder={
              kind === 'modpack'
                ? `Search ${source === 'modrinth' ? 'Modrinth' : 'CurseForge'} modpacks (e.g. Fabulously Optimized, All the Mods, Cobblemon)...`
                : `Search ${source === 'modrinth' ? 'Modrinth' : 'CurseForge'} for ${loader ?? ''} ${folder ?? ''}...`
            }
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        <button type="submit" className="btn-green" disabled={searching}>
          {searching ? <Loader2 size={15} className="spin" /> : <Search size={15} />}
          Search
        </button>
      </form>

      {/* Results Grid */}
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
              key={`${hit.source}:${hit.projectId}`}
              className="option-card"
              style={{ alignItems: 'flex-start' }}
            >
              <div style={{ display: 'flex', gap: 12, flex: 1, minWidth: 0 }}>
                {hit.iconUrl ? (
                  <img
                    src={hit.iconUrl}
                    alt={hit.title}
                    width={46}
                    height={46}
                    style={{ borderRadius: 7, objectFit: 'cover', flexShrink: 0 }}
                  />
                ) : (
                  <div
                    style={{
                      width: 46,
                      height: 46,
                      borderRadius: 7,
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
