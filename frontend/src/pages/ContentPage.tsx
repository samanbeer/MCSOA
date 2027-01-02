import {
  Boxes,
  Check,
  Compass,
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
  onOpenModpacks?: () => void;
}

const CATEGORIES: Record<'plugin' | 'mod' | 'modpack', Array<{ id: string; label: string }>> = {
  plugin: [
    { id: 'all', label: 'All' },
    { id: 'optimization', label: 'Optimization' },
    { id: 'management', label: 'Admin' },
    { id: 'worldgen', label: 'World' },
    { id: 'economy', label: 'Economy' },
    { id: 'utility', label: 'Utility' },
  ],
  mod: [
    { id: 'all', label: 'All' },
    { id: 'optimization', label: 'Optimization' },
    { id: 'technology', label: 'Tech' },
    { id: 'magic', label: 'Magic' },
    { id: 'adventure', label: 'Adventure' },
    { id: 'library', label: 'Library' },
  ],
  modpack: [
    { id: 'all', label: 'All' },
    { id: 'optimization', label: 'Optimization' },
    { id: 'adventure', label: 'Adventure' },
    { id: 'technology', label: 'Tech' },
    { id: 'magic', label: 'Magic' },
    { id: 'kitchen-sink', label: 'Kitchen Sink' },
  ],
};

function formatDownloads(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(0)}k`;
  return String(n);
}

export function ContentPage({ server, onOpenModpacks }: ContentPageProps) {
  const [view, setView] = useState<'installed' | 'browse'>('installed');
  const [supported, setSupported] = useState(true);
  const [folder, setFolder] = useState<string | null>(null);
  const [loader, setLoader] = useState<string | null>(null);
  const [defaultKind, setDefaultKind] = useState<'plugin' | 'mod'>('plugin');
  const [hasCfKey, setHasCfKey] = useState(false);
  const [cfKeyInput, setCfKeyInput] = useState('');
  const [savingKey, setSavingKey] = useState(false);

  const [kind, setKind] = useState<'plugin' | 'mod' | 'modpack'>('plugin');
  const [source, setSource] = useState<'modrinth' | 'curseforge'>('modrinth');
  const [category, setCategory] = useState('all');
  const [needsApiKey, setNeedsApiKey] = useState(false);
  const [apiKeyMsg, setApiKeyMsg] = useState<string | null>(null);

  const [installed, setInstalled] = useState<InstalledContentItem[]>([]);
  const [installedFilter, setInstalledFilter] = useState('');
  const [query, setQuery] = useState('');
  const [hits, setHits] = useState<ContentHit[]>([]);
  const [searching, setSearching] = useState(false);
  const [installingId, setInstallingId] = useState<string | null>(null);
  const [installedIds, setInstalledIds] = useState<Set<string>>(new Set());
  const [uploadingPack, setUploadingPack] = useState(false);
  const [uploadingJar, setUploadingJar] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const packInputRef = useRef<HTMLInputElement>(null);
  const jarInputRef = useRef<HTMLInputElement>(null);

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
      if (!res.supported) setView('browse');
      return initialKind;
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      return 'modpack' as const;
    }
  };

  const runSearch = async (
    q: string,
    src: 'modrinth' | 'curseforge',
    k: 'plugin' | 'mod' | 'modpack',
    cat: string
  ) => {
    setSearching(true);
    setError(null);
    setNeedsApiKey(false);
    setApiKeyMsg(null);
    try {
      const res = await api.searchContent(server.id, q, src, k, cat);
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
      void runSearch('', source, initialKind, 'all');
    });
  }, [server.id, server.software, server.version]);

  const switchKind = (nextKind: 'plugin' | 'mod' | 'modpack') => {
    setKind(nextKind);
    setCategory('all');
    void runSearch(query, source, nextKind, 'all');
  };

  const switchSource = (nextSource: 'modrinth' | 'curseforge') => {
    setSource(nextSource);
    void runSearch(query, nextSource, kind, category);
  };

  const switchCategory = (nextCat: string) => {
    setCategory(nextCat);
    void runSearch(query, source, kind, nextCat);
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
      void runSearch(query, 'curseforge', kind, category);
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
          ? `${res.note} (${res.installedFiles ?? 0} files) — restart server to apply.`
          : `Installed ${res.filename} (${res.version}) — restart server to load.`
      );
      setInstalledIds((prev) => new Set(prev).add(hit.projectId));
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
      setView('installed');
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setUploadingPack(false);
      e.target.value = '';
    }
  };

  const handleUploadJar = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingJar(true);
    setError(null);
    setNotice(null);
    try {
      const res = await api.uploadJar(server.id, file);
      setNotice(`Uploaded ${res.filename} — restart server to load.`);
      await loadInstalled();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setUploadingJar(false);
      e.target.value = '';
    }
  };

  const handleToggle = async (filename: string) => {
    setError(null);
    try {
      await api.toggleContent(server.id, filename);
      await loadInstalled();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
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

  const isAlreadyInstalled = (hit: ContentHit) => {
    const slug = hit.slug.toLowerCase().replace(/[^a-z0-9]/g, '');
    return installed.some((item) =>
      item.filename.toLowerCase().replace(/[^a-z0-9]/g, '').includes(slug)
    );
  };

  const filteredInstalled = installed.filter((i) =>
    i.filename.toLowerCase().includes(installedFilter.trim().toLowerCase())
  );
  const activeCount = installed.filter((i) => i.enabled).length;
  const disabledCount = installed.length - activeCount;

  return (
    <div className="page-container">
      {/* Header + Main Upload Actions */}
      <div className="page-header">
        <div>
          <h1 className="page-title">Content</h1>
          <div style={{ fontSize: 13, color: '#5d6673', fontWeight: 600, marginTop: 2 }}>
            {supported
              ? `${server.software.toUpperCase()} ${server.version} · Folder: /${folder}`
              : server.software === 'pumpkin'
                ? `Pumpkin ${server.version} · Plugins and mods made for other servers do not work with it`
                : `Vanilla ${server.version} · Switch to Paper, Fabric, NeoForge, or Forge for plugins/mods`}
          </div>
        </div>

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <input
            ref={jarInputRef}
            type="file"
            accept=".jar"
            style={{ display: 'none' }}
            onChange={(e) => void handleUploadJar(e)}
          />
          <input
            ref={packInputRef}
            type="file"
            accept=".zip,.mrpack"
            style={{ display: 'none' }}
            onChange={(e) => void handleUploadModpack(e)}
          />
          {supported && (
            <button
              className="btn-outline"
              disabled={uploadingJar}
              onClick={() => jarInputRef.current?.click()}
            >
              {uploadingJar ? <Loader2 size={14} className="spin" /> : <Upload size={14} />}
              Upload .jar
            </button>
          )}
          <button
            className="btn-green"
            onClick={() => onOpenModpacks?.()}
            title="Browse & install full Modpacks with automatic mod loader setup"
          >
            <Boxes size={14} />
            Modpacks (Auto-Setup)
          </button>
        </div>
      </div>

      {/* Top Primary Mode Tabs: Installed vs Browse */}
      <div
        style={{
          display: 'flex',
          gap: 8,
          marginBottom: 18,
          background: '#171a20',
          padding: 6,
          borderRadius: 9,
          width: 'fit-content',
        }}
      >
        {supported && (
          <button
            className={view === 'installed' ? 'btn-green' : 'btn-dark'}
            style={{ border: 'none' }}
            onClick={() => setView('installed')}
          >
            <Package size={15} />
            Installed ({installed.length})
          </button>
        )}
        <button
          className={view === 'browse' ? 'btn-green' : 'btn-dark'}
          style={{ border: 'none' }}
          onClick={() => setView('browse')}
        >
          <Compass size={15} />
          Browse &amp; Install
        </button>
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

      {/* VIEW 1: INSTALLED MANAGER */}
      {view === 'installed' && supported && (
        <div className="options-section" style={{ padding: 0, overflow: 'hidden' }}>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              padding: '14px 18px',
              background: '#171a20',
              color: '#fff',
              gap: 12,
              flexWrap: 'wrap',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <Package size={18} color="#34d042" />
              <span style={{ fontWeight: 800, fontSize: 15 }}>
                {loader === 'paper' ? 'Installed Plugins' : 'Installed Mods'}
              </span>
              <span
                style={{
                  fontSize: 12,
                  background: 'rgba(38,184,50,0.2)',
                  color: '#4ade80',
                  padding: '2px 8px',
                  borderRadius: 999,
                  fontWeight: 700,
                }}
              >
                {activeCount} active
              </span>
              {disabledCount > 0 && (
                <span
                  style={{
                    fontSize: 12,
                    background: 'rgba(156,163,175,0.2)',
                    color: '#d1d5db',
                    padding: '2px 8px',
                    borderRadius: 999,
                    fontWeight: 700,
                  }}
                >
                  {disabledCount} disabled
                </span>
              )}
            </div>

            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 6,
                background: 'rgba(255,255,255,0.08)',
                borderRadius: 6,
                padding: '5px 10px',
              }}
            >
              <Search size={14} color="#9ca3af" />
              <input
                style={{
                  border: 'none',
                  background: 'transparent',
                  color: '#fff',
                  outline: 'none',
                  fontSize: 13,
                  width: 180,
                }}
                placeholder="Filter installed..."
                value={installedFilter}
                onChange={(e) => setInstalledFilter(e.target.value)}
              />
            </div>
          </div>

          {filteredInstalled.length === 0 ? (
            <div style={{ padding: 32, textAlign: 'center', color: '#5d6673' }}>
              <Package size={32} color="#9ca3af" style={{ marginBottom: 8 }} />
              <div style={{ fontWeight: 700, marginBottom: 4 }}>
                {installed.length === 0
                  ? `No ${folder} installed yet`
                  : 'No matching items'}
              </div>
              <div style={{ fontSize: 13, marginBottom: 14 }}>
                Browse Modrinth or CurseForge to install with one click, or upload a .jar / modpack ZIP.
              </div>
              <button className="btn-green" onClick={() => setView('browse')}>
                <Compass size={14} /> Browse {loader === 'paper' ? 'Plugins' : 'Mods'}
              </button>
            </div>
          ) : (
            <div>
              {filteredInstalled.map((item) => (
                <div
                  key={item.filename}
                  className="file-row"
                  style={{ opacity: item.enabled ? 1 : 0.62 }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0, flex: 1 }}>
                    <div
                      style={{
                        width: 34,
                        height: 34,
                        borderRadius: 7,
                        background: item.enabled ? '#eefbf0' : '#f1f4f8',
                        display: 'grid',
                        placeItems: 'center',
                        flexShrink: 0,
                      }}
                    >
                      <Package size={17} color={item.enabled ? '#26b832' : '#9ca3af'} />
                    </div>
                    <div style={{ minWidth: 0 }}>
                      <div
                        style={{
                          fontWeight: 700,
                          fontSize: 14,
                          display: 'flex',
                          alignItems: 'center',
                          gap: 8,
                          flexWrap: 'wrap',
                        }}
                      >
                        <span>{item.displayName ?? item.filename}</span>
                        <span
                          style={{
                            fontSize: 11,
                            fontWeight: 700,
                            padding: '1px 7px',
                            borderRadius: 999,
                            background: item.enabled ? '#dcfce7' : '#e5e7eb',
                            color: item.enabled ? '#166534' : '#4b5563',
                          }}
                        >
                          {item.enabled ? 'Active' : 'Disabled'}
                        </span>
                      </div>
                      <div style={{ fontSize: 12, color: '#6b7280', marginTop: 2 }}>
                        {item.filename} · {item.sizeKb} KB
                      </div>
                    </div>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <button
                      type="button"
                      className={`toggle-switch ${item.enabled ? 'on' : ''}`}
                      title={item.enabled ? 'Disable without deleting' : 'Enable'}
                      onClick={() => void handleToggle(item.filename)}
                    />
                    <button
                      className="btn-outline"
                      style={{ padding: '6px 8px' }}
                      title="Delete permanently"
                      onClick={() => void handleDelete(item.filename)}
                    >
                      <Trash2 size={14} color="#e5242b" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* VIEW 2: BROWSE & INSTALL CATALOG */}
      {view === 'browse' && (
        <div>
          {/* Controls Bar */}
          <div className="options-section" style={{ padding: '14px 16px' }}>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 10,
                flexWrap: 'wrap',
                marginBottom: 12,
              }}
            >
              <div style={{ display: 'flex', gap: 6 }}>
                {supported && (
                  <button
                    className={kind !== 'modpack' ? 'btn-green' : 'btn-outline'}
                    onClick={() => switchKind(defaultKind)}
                  >
                    <Package size={14} />
                    {loader === 'paper' ? 'Plugins' : `Mods (${loader})`}
                  </button>
                )}
                <button
                  className="btn-outline"
                  onClick={() => onOpenModpacks?.()}
                >
                  <Boxes size={14} />
                  Browse Modpacks &rarr;
                </button>
              </div>

              <div style={{ display: 'flex', gap: 6 }}>
                <button
                  className={source === 'modrinth' ? 'btn-dark' : 'btn-outline'}
                  onClick={() => switchSource('modrinth')}
                >
                  Modrinth
                </button>
                <button
                  className={source === 'curseforge' ? 'btn-dark' : 'btn-outline'}
                  onClick={() => switchSource('curseforge')}
                >
                  CurseForge {hasCfKey ? '✓' : ''}
                </button>
              </div>
            </div>

            {/* Search Input */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void runSearch(query, source, kind, category);
              }}
              style={{ display: 'flex', gap: 8 }}
            >
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  flex: 1,
                  background: '#f5f7fa',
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
                      ? `Search ${source === 'modrinth' ? 'Modrinth' : 'CurseForge'} modpacks...`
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

            {/* Category Chips (Modrinth) */}
            {source === 'modrinth' && (
              <div style={{ display: 'flex', gap: 6, marginTop: 10, flexWrap: 'wrap' }}>
                {CATEGORIES[kind].map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => switchCategory(cat.id)}
                    style={{
                      padding: '4px 11px',
                      borderRadius: 999,
                      fontSize: 12,
                      fontWeight: 700,
                      border:
                        category === cat.id
                          ? '1px solid #26b832'
                          : '1px solid #dce2ea',
                      background: category === cat.id ? '#eefbf0' : '#fff',
                      color: category === cat.id ? '#166534' : '#5d6673',
                    }}
                  >
                    {cat.label}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* CurseForge API Key Prompt */}
          {source === 'curseforge' && needsApiKey && (
            <form
              onSubmit={handleSaveCfKey}
              className="options-section"
              style={{ borderColor: 'rgba(38, 184, 50, 0.45)' }}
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

          {/* Results Grid */}
          {searching ? (
            <div style={{ padding: 32, display: 'flex', alignItems: 'center', gap: 10, color: '#5d6673', fontWeight: 600 }}>
              <Loader2 size={18} className="spin" /> Searching {source}...
            </div>
          ) : (
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 330px), 1fr))',
                gap: 12,
              }}
            >
              {hits.map((hit) => {
                const busy = installingId === hit.projectId;
                const already =
                  installedIds.has(hit.projectId) ||
                  (hit.kind !== 'modpack' && isAlreadyInstalled(hit));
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
                          width={48}
                          height={48}
                          style={{ borderRadius: 8, objectFit: 'cover', flexShrink: 0 }}
                        />
                      ) : (
                        <div
                          style={{
                            width: 48,
                            height: 48,
                            borderRadius: 8,
                            background: '#1c1e21',
                            display: 'grid',
                            placeItems: 'center',
                            flexShrink: 0,
                          }}
                        >
                          <Package size={22} color="#26b832" />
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
                        <div style={{ fontSize: 11.5, color: '#6b7280', marginTop: 5, fontWeight: 600 }}>
                          by {hit.author} · {formatDownloads(hit.downloads)} downloads
                        </div>
                      </div>
                    </div>

                    {already ? (
                      <span
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 4,
                          background: '#dcfce7',
                          color: '#166534',
                          fontWeight: 700,
                          fontSize: 12,
                          padding: '6px 10px',
                          borderRadius: 6,
                          flexShrink: 0,
                        }}
                      >
                        <Check size={14} /> Installed
                      </span>
                    ) : (
                      <button
                        className="btn-green"
                        style={{ padding: '6px 11px', flexShrink: 0 }}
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
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
