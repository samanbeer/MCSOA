import {
  Boxes,
  Check,
  Download,
  KeyRound,
  Loader2,
  Package,
  Search,
  Upload,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { api } from '../api';
import type {
  ContentHit,
  ServerView,
  SoftwareId,
  SoftwareInfo,
  SoftwareVersion,
} from '../types';

interface SoftwarePageProps {
  server: ServerView;
  initialTab?: 'modpacks' | null;
  onInitialTabConsumed?: () => void;
  onServerUpdated: (server: ServerView) => void;
}

type SoftwareTab = SoftwareId | 'modpacks';

export function SoftwarePage({
  server,
  initialTab,
  onInitialTabConsumed,
  onServerUpdated,
}: SoftwarePageProps) {
  const [catalog, setCatalog] = useState<SoftwareInfo[]>([]);
  const [selectedTab, setSelectedTab] = useState<SoftwareTab>(
    initialTab ?? server.software
  );
  const [includeSnapshots, setIncludeSnapshots] = useState(false);
  const [versions, setVersions] = useState<SoftwareVersion[]>([]);
  const [loadingVersions, setLoadingVersions] = useState(true);
  const [search, setSearch] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [pendingInstall, setPendingInstall] = useState<{
    software: SoftwareId;
    version: string;
    reinstall: boolean;
  } | null>(null);

  // Modpack installer state
  const [packSource, setPackSource] = useState<'modrinth' | 'curseforge'>('modrinth');
  const [packQuery, setPackQuery] = useState('');
  const [packHits, setPackHits] = useState<ContentHit[]>([]);
  const [packSearching, setPackSearching] = useState(false);
  const [installingPackId, setInstallingPackId] = useState<string | null>(null);
  const [installedPackIds, setInstalledPackIds] = useState<Set<string>>(new Set());
  const [installingPackTitle, setInstallingPackTitle] = useState<string | null>(null);
  const [installLog, setInstallLog] = useState<string[]>([]);
  const [uploadingPack, setUploadingPack] = useState(false);
  const [needsCfKey, setNeedsCfKey] = useState(false);
  const [cfKeyMsg, setCfKeyMsg] = useState<string | null>(null);
  const [cfKeyInput, setCfKeyInput] = useState('');
  const [hasCfKey, setHasCfKey] = useState(false);
  const packInputRef = useRef<HTMLInputElement>(null);

  const locked =
    server.status === 'starting' ||
    server.status === 'online' ||
    server.status === 'stopping' ||
    server.status === 'installing';

  useEffect(() => {
    if (initialTab === 'modpacks') {
      setSelectedTab('modpacks');
      onInitialTabConsumed?.();
    }
  }, [initialTab, onInitialTabConsumed]);

  useEffect(() => {
    api
      .listSoftware()
      .then(setCatalog)
      .catch((err) => setError(err instanceof Error ? err.message : String(err)));
  }, []);

  useEffect(() => {
    if (selectedTab === 'modpacks') {
      void runPackSearch('', packSource);
      return;
    }
    let active = true;
    setLoadingVersions(true);
    setError(null);
    api
      .listSoftwareVersions(selectedTab, includeSnapshots)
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
  }, [selectedTab, includeSnapshots]);

  const runPackSearch = async (q: string, src: 'modrinth' | 'curseforge') => {
    setPackSearching(true);
    setError(null);
    setNeedsCfKey(false);
    setCfKeyMsg(null);
    try {
      const res = await api.searchContent(server.id, q, src, 'modpack');
      setPackHits(res.hits);
      if (res.needsApiKey) {
        setNeedsCfKey(true);
        setCfKeyMsg(res.message ?? 'CurseForge API key required.');
      } else if (src === 'curseforge') {
        setHasCfKey(true);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setPackSearching(false);
    }
  };

  const requestInstallVersion = (ver: string) => {
    if (selectedTab === 'modpacks') return;
    // Default to clean reinstall when switching software type (e.g. Forge -> Vanilla)
    const switchingSoftware = selectedTab !== server.software;
    setPendingInstall({
      software: selectedTab,
      version: ver,
      reinstall: switchingSoftware,
    });
  };

  const confirmInstallVersion = async () => {
    if (!pendingInstall) return;
    const { software, version, reinstall } = pendingInstall;
    setPendingInstall(null);
    setError(null);
    setNotice(null);
    try {
      const updated = await api.installSoftware(
        server.id,
        software,
        version,
        reinstall
      );
      onServerUpdated(updated);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  useEffect(() => {
    const msg = server.installProgress?.message;
    if (!msg) return;
    setInstallLog((prev) => {
      if (prev[prev.length - 1] === msg) return prev;
      const next = [...prev, msg];
      return next.length > 8 ? next.slice(next.length - 8) : next;
    });
  }, [server.installProgress?.message]);

  const handleInstallModpack = async (hit: ContentHit) => {
    if (locked) return;
    setInstallingPackId(hit.projectId);
    setInstallingPackTitle(hit.title);
    setInstallLog([`Starting installation of "${hit.title}"...`]);
    setError(null);
    setNotice(null);
    try {
      const res = await api.installContent(
        server.id,
        hit.projectId,
        hit.source,
        'modpack',
        true
      );
      if (res.server) onServerUpdated(res.server);
      const loaderText =
        res.detectedSoftware && res.detectedVersion
          ? ` Auto-installed ${res.detectedSoftware.toUpperCase()} ${res.detectedVersion}!`
          : '';
      const disabledText =
        res.disabledClientMods && res.disabledClientMods > 0
          ? ` Disabled ${res.disabledClientMods} client-only mod(s) automatically.`
          : '';
      setNotice(
        `${res.note ?? `Installed ${hit.title}`} (${res.installedFiles ?? 0} mods).${loaderText}${disabledText}`
      );
      setInstalledPackIds((prev) => new Set(prev).add(hit.projectId));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setInstallingPackId(null);
      setInstallingPackTitle(null);
    }
  };

  const handleUploadModpack = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingPack(true);
    setInstallingPackTitle(file.name);
    setInstallLog([`Uploading "${file.name}"...`]);
    setError(null);
    setNotice(null);
    try {
      const res = await api.uploadModpackZip(server.id, file, true);
      if (res.server) onServerUpdated(res.server);
      const loaderText =
        res.detectedSoftware && res.detectedVersion
          ? ` Auto-installed ${res.detectedSoftware.toUpperCase()} ${res.detectedVersion}!`
          : '';
      const disabledText =
        res.disabledClientMods && res.disabledClientMods > 0
          ? ` Disabled ${res.disabledClientMods} client-only mod(s) automatically.`
          : '';
      setNotice(
        `${res.note ?? `Installed ${file.name}`} (${res.installedFiles} mods).${loaderText}${disabledText}`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setUploadingPack(false);
      setInstallingPackTitle(null);
      e.target.value = '';
    }
  };

  const handleSaveCfKey = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cfKeyInput.trim()) return;
    try {
      await api.saveCurseForgeKey(server.id, cfKeyInput.trim());
      setHasCfKey(true);
      setCfKeyInput('');
      setNeedsCfKey(false);
      void runPackSearch(packQuery, 'curseforge');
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
      {notice && (
        <div
          style={{
            background: '#eefbf0',
            border: '1px solid #86efac',
            color: '#166534',
            padding: '11px 15px',
            borderRadius: 7,
            fontSize: 13.5,
            fontWeight: 600,
            marginBottom: 16,
            display: 'flex',
            alignItems: 'center',
            gap: 8,
          }}
        >
          <Check size={16} /> {notice}
        </div>
      )}

      {/* Live Modpack Installation Modal (always visible even when scrolled down) */}
      {(Boolean(installingPackId) || uploadingPack) && (() => {
        const prog = server.installProgress;
        const stage = prog?.stage ?? 'archive';
        const pct = Math.max(2, Math.min(100, prog?.percent ?? 3));
        const currentMsg =
          prog?.message ??
          (uploadingPack
            ? `Uploading "${installingPackTitle ?? 'modpack'}"...`
            : `Connecting & preparing "${installingPackTitle ?? 'modpack'}"...`);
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
          <div className="modal-backdrop" style={{ zIndex: 1200 }}>
            <div
              className="modal-card"
              style={{
                maxWidth: 540,
                width: '92vw',
                background: '#181b20',
                color: '#f3f4f6',
                border: '1px solid rgba(38,184,50,0.4)',
                padding: 22,
              }}
            >
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 12,
                  marginBottom: 14,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                  <Loader2 size={22} className="spin" color="#26b832" style={{ flexShrink: 0 }} />
                  <div style={{ minWidth: 0 }}>
                    <div
                      style={{
                        fontSize: 11.5,
                        textTransform: 'uppercase',
                        letterSpacing: '0.07em',
                        color: '#4ade80',
                        fontWeight: 800,
                      }}
                    >
                      Installing Modpack
                    </div>
                    <div
                      style={{
                        fontSize: 16,
                        fontWeight: 800,
                        color: '#ffffff',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {installingPackTitle ?? 'Modpack'}
                    </div>
                  </div>
                </div>
                <span style={{ fontSize: 22, fontWeight: 800, color: '#4ade80' }}>
                  {pct}%
                </span>
              </div>

              <div
                className="progress-track"
                style={{ height: 10, borderRadius: 999, overflow: 'hidden', marginBottom: 14 }}
              >
                <div
                  className="progress-fill"
                  style={{ width: `${pct}%`, transition: 'width 200ms ease' }}
                />
              </div>

              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(4, minmax(0, 1fr))',
                  gap: 6,
                  marginBottom: 14,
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
                        padding: '6px 6px',
                        borderRadius: 6,
                        fontSize: 11.5,
                        fontWeight: 700,
                        background: done
                          ? 'rgba(38,184,50,0.2)'
                          : active
                          ? 'rgba(14,165,233,0.22)'
                          : 'rgba(255,255,255,0.05)',
                        color: done ? '#4ade80' : active ? '#38bdf8' : '#9ca3af',
                        border: active
                          ? '1px solid rgba(56,189,248,0.5)'
                          : '1px solid transparent',
                      }}
                    >
                      {done ? (
                        <Check size={12} />
                      ) : active ? (
                        <Loader2 size={12} className="spin" />
                      ) : null}
                      <span>{st.label}</span>
                    </div>
                  );
                })}
              </div>

              <div
                style={{
                  background: '#101216',
                  border: '1px solid rgba(255,255,255,0.08)',
                  borderRadius: 8,
                  padding: '10px 12px',
                  fontFamily: 'Consolas, monospace',
                  fontSize: 12,
                  lineHeight: 1.55,
                  color: '#cbd5e1',
                  maxHeight: 150,
                  overflowY: 'auto',
                }}
              >
                <div style={{ color: '#4ade80', fontWeight: 700, marginBottom: 4 }}>
                  ▶ {currentMsg}
                </div>
                {installLog
                  .filter((l) => l !== currentMsg)
                  .slice(-5)
                  .map((line, i) => (
                    <div key={i} style={{ color: '#9ca3af', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      ✓ {line}
                    </div>
                  ))}
              </div>

              <div style={{ marginTop: 10, fontSize: 12, color: '#9ca3af', textAlign: 'center' }}>
                MCSOA will automatically install the matching Forge/Fabric loader &amp; disable client-only mods.
              </div>
            </div>
          </div>
        );
      })()}

      {server.status === 'installing' && server.installProgress && (() => {
        const stage = server.installProgress.stage;
        const pct = Math.max(0, Math.min(100, server.installProgress.percent));
        const isModpackFlow =
          stage === 'archive' || stage === 'overrides' || stage === 'mods' || stage === 'scan' || Boolean(installingPackId) || uploadingPack;
        const steps = [
          { key: 'archive', label: '1. Archive' },
          { key: 'mods', label: '2. Mods' },
          { key: 'scan', label: '3. Scan & Config' },
          { key: 'software', label: '4. Mod Loader' },
        ];
        const stageRank = (s: string) => {
          if (s === 'archive') return 0;
          if (s === 'overrides' || s === 'mods') return 1;
          if (s === 'scan') return 2;
          return 3;
        };
        const currentRank = stageRank(stage);

        return (
          <div
            style={{
              background: '#181b20',
              color: '#fff',
              borderRadius: 10,
              padding: 18,
              marginBottom: 20,
              border: '1px solid rgba(38,184,50,0.35)',
              boxShadow: '0 8px 24px rgba(0,0,0,0.22)',
            }}
          >
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                marginBottom: 10,
                gap: 12,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                <Loader2 size={18} className="spin" color="#26b832" style={{ flexShrink: 0 }} />
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: 12, textTransform: 'uppercase', letterSpacing: '0.06em', color: '#4ade80', fontWeight: 700 }}>
                    {isModpackFlow ? 'Installing Modpack' : 'Installing Server Software'}
                  </div>
                  <div style={{ fontSize: 14, fontWeight: 600, color: '#f3f4f6', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {server.installProgress.message}
                  </div>
                </div>
              </div>
              <span style={{ fontSize: 18, fontWeight: 800, color: '#4ade80', flexShrink: 0 }}>
                {pct}%
              </span>
            </div>

            <div className="progress-track" style={{ height: 10, borderRadius: 999, overflow: 'hidden' }}>
              <div
                className="progress-fill"
                style={{ width: `${pct}%`, transition: 'width 220ms ease' }}
              />
            </div>

            {isModpackFlow && (
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(4, minmax(0, 1fr))',
                  gap: 8,
                  marginTop: 14,
                }}
              >
                {steps.map((st, idx) => {
                  const done = idx < currentRank;
                  const active = idx === currentRank;
                  return (
                    <div
                      key={st.key}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: 6,
                        padding: '6px 8px',
                        borderRadius: 6,
                        fontSize: 12,
                        fontWeight: 700,
                        background: done
                          ? 'rgba(38,184,50,0.18)'
                          : active
                          ? 'rgba(14,165,233,0.18)'
                          : 'rgba(255,255,255,0.05)',
                        color: done ? '#4ade80' : active ? '#38bdf8' : '#9ca3af',
                        border: active ? '1px solid rgba(56,189,248,0.45)' : '1px solid transparent',
                      }}
                    >
                      {done ? (
                        <Check size={13} />
                      ) : active ? (
                        <Loader2 size={13} className="spin" />
                      ) : null}
                      <span>{st.label}</span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        );
      })()}

      {locked && server.status !== 'installing' && (
        <div
          style={{
            background: '#fffbeb',
            border: '1px solid #fde68a',
            color: '#92400e',
            padding: '10px 14px',
            borderRadius: 6,
            marginBottom: 16,
            fontSize: 13.5,
            fontWeight: 600,
          }}
        >
          Stop the server before switching software, versions, or installing a modpack.
        </div>
      )}

      {/* Software Type Selector (Vanilla, Paper, Fabric, Forge + Modpacks) */}
      <div className="software-grid">
        {catalog.map((sw) => {
          const isSelected = selectedTab === sw.id;
          const isCurrent = server.software === sw.id;
          return (
            <button
              key={sw.id}
              className={`software-card ${isSelected ? 'selected' : ''}`}
              onClick={() => setSelectedTab(sw.id)}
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
              <p style={{ fontSize: 13, color: '#b0b7c3', lineHeight: 1.45 }}>
                {sw.description}
              </p>
            </button>
          );
        })}

        {/* Modpacks Card */}
        <button
          className={`software-card ${selectedTab === 'modpacks' ? 'selected' : ''}`}
          onClick={() => setSelectedTab('modpacks')}
        >
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              marginBottom: 8,
            }}
          >
            <span
              style={{
                fontSize: 18,
                fontWeight: 800,
                display: 'inline-flex',
                alignItems: 'center',
                gap: 7,
              }}
            >
              <Boxes size={18} color="#34d042" />
              Modpacks
            </span>
            <span
              style={{
                fontSize: 11,
                fontWeight: 700,
                padding: '3px 8px',
                borderRadius: 999,
                background: '#26b832',
                color: '#fff',
              }}
            >
              Auto-Setup
            </span>
          </div>
          <p style={{ fontSize: 13, color: '#b0b7c3', lineHeight: 1.45 }}>
            Search Modrinth or CurseForge modpacks, or upload a .zip / .mrpack —
            automatically installs the matching Forge/Fabric version.
          </p>
        </button>
      </div>

      {/* MODPACKS VIEW */}
      {selectedTab === 'modpacks' ? (
        <div>
          <div className="options-section" style={{ padding: '16px 18px' }}>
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
                <button
                  className={packSource === 'modrinth' ? 'btn-dark' : 'btn-outline'}
                  onClick={() => {
                    setPackSource('modrinth');
                    void runPackSearch(packQuery, 'modrinth');
                  }}
                >
                  Modrinth
                </button>
                <button
                  className={packSource === 'curseforge' ? 'btn-dark' : 'btn-outline'}
                  onClick={() => {
                    setPackSource('curseforge');
                    void runPackSearch(packQuery, 'curseforge');
                  }}
                >
                  CurseForge {hasCfKey ? '✓' : ''}
                </button>
              </div>

              <div>
                <input
                  ref={packInputRef}
                  type="file"
                  accept=".zip,.mrpack"
                  style={{ display: 'none' }}
                  onChange={(e) => void handleUploadModpack(e)}
                />
                <button
                  className="btn-green"
                  disabled={locked || uploadingPack}
                  onClick={() => packInputRef.current?.click()}
                >
                  {uploadingPack ? (
                    <Loader2 size={14} className="spin" />
                  ) : (
                    <Upload size={14} />
                  )}
                  {uploadingPack
                    ? 'Installing Modpack & Loader...'
                    : 'Upload Modpack (.zip / .mrpack)'}
                </button>
              </div>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                void runPackSearch(packQuery, packSource);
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
                  placeholder={`Search ${packSource === 'modrinth' ? 'Modrinth' : 'CurseForge'} modpacks (e.g. Cobblemon, All the Mods, Better MC)...`}
                  value={packQuery}
                  onChange={(e) => setPackQuery(e.target.value)}
                />
              </div>
              <button type="submit" className="btn-green" disabled={packSearching}>
                {packSearching ? <Loader2 size={15} className="spin" /> : <Search size={15} />}
                Search
              </button>
            </form>
          </div>

          {packSource === 'curseforge' && needsCfKey && (
            <form onSubmit={handleSaveCfKey} className="options-section">
              <div className="options-section-title">
                <KeyRound size={17} color="#26b832" />
                Connect CurseForge API Key
              </div>
              <p style={{ fontSize: 13.5, color: '#5f6670', marginBottom: 12 }}>
                {cfKeyMsg}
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
                <button type="submit" className="btn-green">
                  <KeyRound size={14} /> Save Key
                </button>
              </div>
            </form>
          )}

          {packSearching ? (
            <div style={{ padding: 28, display: 'flex', gap: 10, alignItems: 'center', color: '#5d6673' }}>
              <Loader2 size={18} className="spin" /> Searching modpacks...
            </div>
          ) : (
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fill, minmax(330px, 1fr))',
                gap: 12,
              }}
            >
              {packHits.map((hit) => {
                const busy = installingPackId === hit.projectId;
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
                          by {hit.author} · {(hit.downloads / 1000).toFixed(0)}k downloads
                        </div>
                      </div>
                    </div>

                    {installedPackIds.has(hit.projectId) ? (
                      <span
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 5,
                          padding: '6px 11px',
                          borderRadius: 6,
                          fontSize: 12.5,
                          fontWeight: 700,
                          background: 'rgba(38,184,50,0.16)',
                          color: '#16a34a',
                          border: '1px solid rgba(38,184,50,0.35)',
                          flexShrink: 0,
                        }}
                      >
                        <Check size={14} />
                        Installed
                      </span>
                    ) : (
                      <button
                        className="btn-green"
                        style={{ padding: '6px 11px', flexShrink: 0 }}
                        disabled={locked || busy || installingPackId !== null}
                        onClick={() => void handleInstallModpack(hit)}
                      >
                        {busy ? <Loader2 size={14} className="spin" /> : <Download size={14} />}
                        {busy ? 'Installing...' : 'Install'}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : (
        /* STANDARD SOFTWARE VERSIONS VIEW */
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

            {(selectedTab === 'vanilla' || selectedTab === 'fabric') && (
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
              <Loader2 size={18} className="spin" /> Loading {selectedTab}{' '}
              versions...
            </div>
          ) : (
            <div className="version-list">
              {filtered.slice(0, 90).map((v) => {
                const installed =
                  server.software === selectedTab &&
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
                        onClick={() => requestInstallVersion(v.version)}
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
      )}

      {/* Clean Reinstall Confirmation Modal (Exaroton-style) */}
      {pendingInstall && (
        <div className="modal-backdrop" onClick={() => setPendingInstall(null)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <span>
                Install {pendingInstall.software.toUpperCase()}{' '}
                {pendingInstall.version}
              </span>
            </div>
            <div className="modal-body">
              <p style={{ fontSize: 14, color: '#5d6673', lineHeight: 1.55 }}>
                You are switching{' '}
                <strong>{server.name}</strong> from{' '}
                <strong>
                  {server.software.toUpperCase()} {server.version}
                </strong>{' '}
                to{' '}
                <strong>
                  {pendingInstall.software.toUpperCase()} {pendingInstall.version}
                </strong>
                .
              </p>

              <label
                className="option-card"
                style={{
                  cursor: 'pointer',
                  borderColor: pendingInstall.reinstall ? '#e5242b' : '#e2e7ef',
                  background: pendingInstall.reinstall ? '#fef2f2' : '#fff',
                }}
              >
                <div style={{ flex: 1 }}>
                  <div className="option-label" style={{ color: pendingInstall.reinstall ? '#991b1b' : undefined }}>
                    Reinstall server (reset world, mods &amp; plugins)
                  </div>
                  <div className="option-desc">
                    Recommended when changing software (e.g. Forge → Vanilla) so old world &amp; mods do not carry over. Your port and server.properties are kept.
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={pendingInstall.reinstall}
                  onChange={(e) =>
                    setPendingInstall((p) =>
                      p ? { ...p, reinstall: e.target.checked } : null
                    )
                  }
                  style={{ width: 20, height: 20, accentColor: '#e5242b' }}
                />
              </label>
            </div>
            <div className="modal-footer">
              <button
                className="btn-outline"
                onClick={() => setPendingInstall(null)}
              >
                Cancel
              </button>
              <button
                className={pendingInstall.reinstall ? 'btn-danger' : 'btn-green'}
                onClick={() => void confirmInstallVersion()}
              >
                <Download size={14} />
                {pendingInstall.reinstall
                  ? 'Wipe & Install'
                  : 'Install (Keep World)'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
