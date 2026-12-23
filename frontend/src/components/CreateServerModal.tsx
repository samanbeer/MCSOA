import { Loader2, Plus, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api } from '../api';
import type { ServerView, SoftwareId, SoftwareVersion } from '../types';

interface CreateServerModalProps {
  maxMemoryMb: number;
  onCreated: (server: ServerView) => void;
  onClose: () => void;
}

export function CreateServerModal({
  maxMemoryMb,
  onCreated,
  onClose,
}: CreateServerModalProps) {
  const [name, setName] = useState('MyServer');
  const [software, setSoftware] = useState<SoftwareId>('paper');
  const [versions, setVersions] = useState<SoftwareVersion[]>([]);
  const [version, setVersion] = useState('');
  const [loadingVersions, setLoadingVersions] = useState(true);
  const [memoryMb, setMemoryMb] = useState(
    Math.min(2048, Math.max(1024, Math.floor(maxMemoryMb / 2)))
  );
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoadingVersions(true);
    setError(null);
    api
      .listSoftwareVersions(software, false)
      .then((list) => {
        if (!active) return;
        setVersions(list);
        setVersion(list[0]?.version ?? '');
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : String(err));
      })
      .finally(() => {
        if (active) setLoadingVersions(false);
      });
    return () => {
      active = false;
    };
  }, [software]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !version) return;
    setSubmitting(true);
    setError(null);
    try {
      const server = await api.createServer({
        name: name.trim(),
        software,
        version,
        memoryMb,
      });
      onCreated(server);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setSubmitting(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <form
        className="modal-card"
        onSubmit={handleSubmit}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Plus size={18} color="#26b832" />
            Create a Server
          </span>
          <button
            type="button"
            onClick={onClose}
            style={{ background: 'none', border: 'none', color: '#9ca3af' }}
          >
            <X size={20} />
          </button>
        </div>

        <div className="modal-body">
          {error && <div className="alert-error">{error}</div>}

          <div className="form-field">
            <label>Server Name</label>
            <input
              className="option-input"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Samanbest"
              required
              autoFocus
            />
          </div>

          <div className="form-field">
            <label>Software</label>
            <select
              className="option-select"
              value={software}
              onChange={(e) => setSoftware(e.target.value as SoftwareId)}
            >
              <option value="paper">Paper (Recommended — Fast + Plugins)</option>
              <option value="vanilla">Vanilla (Official Mojang)</option>
              <option value="fabric">Fabric (Lightweight Mods)</option>
              <option value="forge">Forge (Classic Mods &amp; Modpacks)</option>
            </select>
          </div>

          <div className="form-field">
            <label>Minecraft Version</label>
            {loadingVersions ? (
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  fontSize: 13.5,
                  color: '#5f6670',
                  padding: '8px 0',
                }}
              >
                <Loader2 size={16} className="spin" /> Loading versions...
              </div>
            ) : (
              <select
                className="option-select"
                value={version}
                onChange={(e) => setVersion(e.target.value)}
                required
              >
                {versions.slice(0, 60).map((v) => (
                  <option key={v.version} value={v.version}>
                    {v.version}
                  </option>
                ))}
              </select>
            )}
          </div>

          <div className="form-field">
            <label>Memory (RAM): {memoryMb} MB</label>
            <input
              type="range"
              min={512}
              max={Math.max(2048, Math.min(16384, maxMemoryMb - 512))}
              step={256}
              value={memoryMb}
              onChange={(e) => setMemoryMb(Number(e.target.value))}
            />
            <span style={{ fontSize: 12, color: '#5f6670' }}>
              Host total RAM: {(maxMemoryMb / 1024).toFixed(1)} GB. Minecraft EULA
              will be accepted automatically.
            </span>
          </div>
        </div>

        <div className="modal-footer">
          <button type="button" className="btn-outline" onClick={onClose}>
            Cancel
          </button>
          <button
            type="submit"
            className="btn-green"
            disabled={submitting || loadingVersions || !version}
          >
            {submitting ? (
              <>
                <Loader2 size={15} className="spin" /> Creating...
              </>
            ) : (
              <>
                <Plus size={15} /> Create Server
              </>
            )}
          </button>
        </div>
      </form>
    </div>
  );
}
