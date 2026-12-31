import { Check, Download, KeyRound, Loader2, Package, Search, Upload } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { api } from '../../api';
import type { ContentHit, ServerView } from '../../types';

interface ModpackBrowserProps {
  server: ServerView;
  locked: boolean;
  installingId: string | null;
  installedIds: Set<string>;
  uploading: boolean;
  onInstall: (hit: ContentHit) => void;
  onUpload: (file: File) => void;
  onError: (message: string | null) => void;
}

export function ModpackBrowser({
  server,
  locked,
  installingId,
  installedIds,
  uploading,
  onInstall,
  onUpload,
  onError,
}: ModpackBrowserProps) {
  const [packSource, setPackSource] = useState<'modrinth' | 'curseforge'>('modrinth');
  const [packQuery, setPackQuery] = useState('');
  const [packHits, setPackHits] = useState<ContentHit[]>([]);
  const [packSearching, setPackSearching] = useState(false);
  const [needsCfKey, setNeedsCfKey] = useState(false);
  const [cfKeyMsg, setCfKeyMsg] = useState<string | null>(null);
  const [cfKeyInput, setCfKeyInput] = useState('');
  const [hasCfKey, setHasCfKey] = useState(false);
  const packInputRef = useRef<HTMLInputElement>(null);

  const runPackSearch = async (q: string, src: 'modrinth' | 'curseforge') => {
    setPackSearching(true);
    onError(null);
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
      onError(err instanceof Error ? err.message : String(err));
    } finally {
      setPackSearching(false);
    }
  };

  useEffect(() => {
    void runPackSearch('', packSource);
  }, []);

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
      onError(err instanceof Error ? err.message : String(err));
    }
  };

  return (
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
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (file) onUpload(file);
              }}
            />
            <button
              className="btn-green"
              disabled={locked || uploading}
              onClick={() => packInputRef.current?.click()}
            >
              {uploading ? (
                <Loader2 size={14} className="spin" />
              ) : (
                <Upload size={14} />
              )}
              {uploading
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
            gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 330px), 1fr))',
            gap: 12,
          }}
        >
          {packHits.map((hit) => {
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

                {installedIds.has(hit.projectId) ? (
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
                    disabled={locked || busy || installingId !== null}
                    onClick={() => onInstall(hit)}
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
  );
}
