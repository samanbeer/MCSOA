import { Boxes, Check } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api } from '../api';
import {
  ConfirmInstallModal,
  type InstallTarget,
} from '../components/software/ConfirmInstallModal';
import { InstallProgressCard, ModpackInstallModal } from '../components/software/InstallProgress';
import { ModpackBrowser } from '../components/software/ModpackBrowser';
import { VersionList } from '../components/software/VersionList';
import type { ContentHit, NavTab, ServerView, SoftwareId, SoftwareInfo } from '../types';

interface SoftwarePageProps {
  server: ServerView;
  initialTab?: 'modpacks' | null;
  onInitialTabConsumed?: () => void;
  onNavigate?: (tab: NavTab) => void;
  onServerUpdated: (server: ServerView) => void;
}

type SoftwareTab = SoftwareId | 'modpacks';

export function SoftwarePage({
  server,
  initialTab,
  onInitialTabConsumed,
  onNavigate,
  onServerUpdated,
}: SoftwarePageProps) {
  const [catalog, setCatalog] = useState<SoftwareInfo[]>([]);
  const [selectedTab, setSelectedTab] = useState<SoftwareTab>(
    initialTab ?? server.software
  );
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [pendingInstall, setPendingInstall] = useState<InstallTarget | null>(null);

  // Modpack installer state
  const [installingPackId, setInstallingPackId] = useState<string | null>(null);
  const [installedPackIds, setInstalledPackIds] = useState<Set<string>>(new Set());
  const [installingPackTitle, setInstallingPackTitle] = useState<string | null>(null);
  const [installLog, setInstallLog] = useState<string[]>([]);
  const [uploadingPack, setUploadingPack] = useState(false);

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

    // Immediately show installing state and redirect to the Server Dashboard
    onServerUpdated({
      ...server,
      status: 'installing',
      installProgress: {
        stage: 'archive',
        percent: 2,
        message: `Starting installation of "${hit.title}"...`,
      },
    });
    onNavigate?.('server');

    try {
      const res = await api.installContent(
        server.id,
        hit.projectId,
        hit.source,
        'modpack',
        true
      );
      if (res.server) onServerUpdated(res.server);
      setInstalledPackIds((prev) => new Set(prev).add(hit.projectId));
    } catch (err) {
      onServerUpdated({
        ...server,
        status: 'offline',
        installProgress: null,
        lastError: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setInstallingPackId(null);
      setInstallingPackTitle(null);
    }
  };

  const handleUploadModpack = async (file: File) => {
    setUploadingPack(true);
    setInstallingPackTitle(file.name);
    setInstallLog([`Uploading "${file.name}"...`]);
    setError(null);
    setNotice(null);

    onServerUpdated({
      ...server,
      status: 'installing',
      installProgress: {
        stage: 'archive',
        percent: 3,
        message: `Uploading "${file.name}"...`,
      },
    });
    onNavigate?.('server');

    try {
      const res = await api.uploadModpackZip(server.id, file, true);
      if (res.server) onServerUpdated(res.server);
    } catch (err) {
      onServerUpdated({
        ...server,
        status: 'offline',
        installProgress: null,
        lastError: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setUploadingPack(false);
      setInstallingPackTitle(null);
    }
  };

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

      {(installingPackId !== null || uploadingPack) && (
        <ModpackInstallModal
          title={installingPackTitle ?? 'Modpack'}
          uploading={uploadingPack}
          progress={server.installProgress}
          log={installLog}
        />
      )}

      {server.status === 'installing' && server.installProgress && (
        <InstallProgressCard progress={server.installProgress} />
      )}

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

      {/* Software Type Selector (Vanilla, Paper, Fabric, NeoForge, Forge + Modpacks) */}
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
            automatically installs the matching mod loader.
          </p>
        </button>
      </div>

      {selectedTab === 'modpacks' ? (
        <ModpackBrowser
          server={server}
          locked={locked}
          installingId={installingPackId}
          installedIds={installedPackIds}
          uploading={uploadingPack}
          onInstall={(hit) => void handleInstallModpack(hit)}
          onUpload={(file) => void handleUploadModpack(file)}
          onError={setError}
        />
      ) : (
        <VersionList
          server={server}
          software={selectedTab}
          locked={locked}
          onInstall={requestInstallVersion}
          onError={setError}
        />
      )}

      {pendingInstall && (
        <ConfirmInstallModal
          server={server}
          target={pendingInstall}
          onChange={setPendingInstall}
          onConfirm={() => void confirmInstallVersion()}
          onCancel={() => setPendingInstall(null)}
        />
      )}
    </div>
  );
}
