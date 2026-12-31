import {
  Archive,
  Download,
  Loader2,
  Plus,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { api } from '../api';
import type { BackupInfo, ServerView } from '../types';

const INTERVALS = [
  { hours: 0, label: 'Off' },
  { hours: 6, label: 'Every 6 hours' },
  { hours: 12, label: 'Every 12 hours' },
  { hours: 24, label: 'Every day' },
  { hours: 168, label: 'Every week' },
];
const KEEP_OPTIONS = [3, 5, 7, 14, 30];

interface BackupsPageProps {
  server: ServerView;
  onServerUpdated: (server: ServerView) => void;
}

export function BackupsPage({ server, onServerUpdated }: BackupsPageProps) {
  const [backups, setBackups] = useState<BackupInfo[]>([]);
  const [label, setLabel] = useState('');
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [restoring, setRestoring] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const isLocked = server.status !== 'offline' && server.status !== 'crashed';

  const load = async () => {
    setLoading(true);
    try {
      setBackups(await api.listBackups(server.id));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, [server.id]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreating(true);
    setError(null);
    try {
      await api.createBackup(server.id, label.trim() || undefined);
      setLabel('');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setCreating(false);
    }
  };

  const schedule = server.backupSchedule;
  const handleSchedule = async (intervalHours: number, keep: number) => {
    setError(null);
    try {
      onServerUpdated(
        await api.updateServer(server.id, {
          backupSchedule: intervalHours > 0 ? { intervalHours, keep } : null,
        })
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleRestore = async (filename: string) => {
    if (
      !window.confirm(
        `Restore backup "${filename}"? Current server files will be replaced.`
      )
    ) {
      return;
    }
    setRestoring(filename);
    setError(null);
    try {
      await api.restoreBackup(server.id, filename);
      alert('Backup restored successfully!');
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setRestoring(null);
    }
  };

  const handleDelete = async (filename: string) => {
    if (!window.confirm(`Delete backup "${filename}"?`)) return;
    try {
      await api.deleteBackup(server.id, filename);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <div className="page-container">
      <div className="page-header">
        <h1 className="page-title">Backups</h1>
      </div>

      {error && <div className="alert-error">{error}</div>}

      <form
        onSubmit={handleCreate}
        style={{
          display: 'flex',
          gap: 8,
          marginBottom: 20,
          background: '#f4f6f8',
          padding: 14,
          borderRadius: 6,
          border: '1px solid #e2e6ea',
          flexWrap: 'wrap',
        }}
      >
        <input
          className="option-input"
          style={{ flex: '1 1 240px' }}
          placeholder="Optional backup label (e.g. before-update)..."
          value={label}
          onChange={(e) => setLabel(e.target.value)}
        />
        <button type="submit" className="btn-green" disabled={creating}>
          {creating ? <Loader2 size={15} className="spin" /> : <Plus size={15} />}
          {creating ? 'Creating Backup...' : 'Create Backup Now'}
        </button>
      </form>

      <div className="option-card" style={{ marginBottom: 20 }}>
        <div>
          <div className="option-label">Scheduled backups</div>
          <div className="option-desc">
            Made only when the world changed since the last one. Backups you create yourself are never
            deleted automatically.
          </div>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <select
            className="option-select"
            aria-label="How often to back up"
            value={schedule?.intervalHours ?? 0}
            onChange={(e) => void handleSchedule(Number(e.target.value), schedule?.keep ?? 7)}
          >
            {INTERVALS.map((i) => (
              <option key={i.hours} value={i.hours}>
                {i.label}
              </option>
            ))}
          </select>
          {schedule && (
            <select
              className="option-select"
              aria-label="How many scheduled backups to keep"
              value={schedule.keep}
              onChange={(e) => void handleSchedule(schedule.intervalHours, Number(e.target.value))}
            >
              {KEEP_OPTIONS.map((n) => (
                <option key={n} value={n}>
                  Keep last {n}
                </option>
              ))}
            </select>
          )}
        </div>
      </div>

      {loading ? (
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <Loader2 size={18} className="spin" /> Loading backups...
        </div>
      ) : backups.length === 0 ? (
        <div className="option-card" style={{ color: '#5f6670' }}>
          <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Archive size={16} /> No backups yet. Create your first snapshot above.
          </span>
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {backups.map((b) => (
            <div key={b.filename} className="option-card">
              <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                <Archive size={20} color="#26b832" />
                <div>
                  <div className="option-label">{b.filename}</div>
                  <div className="option-desc">
                    {b.sizeMb} MB · {new Date(b.createdAt).toLocaleString()}
                  </div>
                </div>
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                <button
                  className="btn-dark"
                  disabled={isLocked || restoring !== null}
                  onClick={() => void handleRestore(b.filename)}
                  title={isLocked ? 'Stop server to restore' : 'Restore backup'}
                >
                  {restoring === b.filename ? (
                    <Loader2 size={14} className="spin" />
                  ) : (
                    <RotateCcw size={14} />
                  )}
                  Restore
                </button>
                <a
                  className="btn-green"
                  style={{ textDecoration: 'none' }}
                  href={`/api/servers/${server.id}/backups/${encodeURIComponent(b.filename)}/download`}
                >
                  <Download size={14} /> Download
                </a>
                <button
                  className="btn-danger"
                  onClick={() => void handleDelete(b.filename)}
                >
                  <Trash2 size={14} />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
