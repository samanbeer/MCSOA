import {
  ArrowLeft,
  Download,
  File,
  Folder,
  FolderPlus,
  Loader2,
  RefreshCw,
  Save,
  Trash2,
  Upload,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { api } from '../api';
import type { FileEntry, ServerView } from '../types';

interface FilesPageProps {
  server: ServerView;
}

const TEXT_EXTS = new Set([
  '.txt', '.yml', '.yaml', '.json', '.properties', '.toml', '.cfg', '.conf',
  '.ini', '.log', '.md', '.sh', '.bat', '.mcmeta', '.xml',
]);

function isEditableFile(name: string): boolean {
  const lower = name.toLowerCase();
  const dot = lower.lastIndexOf('.');
  if (dot === -1) return false;
  return TEXT_EXTS.has(lower.slice(dot));
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function FilesPage({ server }: FilesPageProps) {
  const [cwd, setCwd] = useState('');
  const [entries, setEntries] = useState<FileEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [editingPath, setEditingPath] = useState<string | null>(null);
  const [editorContent, setEditorContent] = useState('');
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const loadDir = async (dirPath: string) => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.listFiles(server.id, dirPath);
      setCwd(res.path);
      setEntries(res.entries);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setEditingPath(null);
    void loadDir('');
  }, [server.id]);

  const openEntry = async (entry: FileEntry) => {
    if (entry.isDirectory) {
      void loadDir(entry.path);
      return;
    }
    if (!isEditableFile(entry.name)) {
      window.open(
        `/api/servers/${server.id}/files/download?path=${encodeURIComponent(entry.path)}`,
        '_blank'
      );
      return;
    }
    setError(null);
    try {
      const res = await api.readFileContent(server.id, entry.path);
      setEditingPath(res.path);
      setEditorContent(res.content);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleSave = async () => {
    if (!editingPath) return;
    setSaving(true);
    setError(null);
    try {
      await api.saveFileContent(server.id, editingPath, editorContent);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  const handleNewFolder = async () => {
    const name = window.prompt('New folder name:');
    if (!name?.trim()) return;
    const target = cwd ? `${cwd}/${name.trim()}` : name.trim();
    try {
      await api.mkdir(server.id, target);
      void loadDir(cwd);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    setError(null);
    try {
      await api.uploadFile(server.id, cwd, file);
      void loadDir(cwd);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setUploading(false);
      e.target.value = '';
    }
  };

  const handleDelete = async (entry: FileEntry) => {
    if (!window.confirm(`Delete "${entry.name}"?`)) return;
    try {
      await api.deleteFile(server.id, entry.path);
      void loadDir(cwd);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const breadcrumbs = cwd ? cwd.split('/') : [];

  if (editingPath) {
    return (
      <div className="page-container">
        <div className="page-header">
          <h1 className="page-title" style={{ fontSize: 24 }}>
            Editing: {editingPath}
          </h1>
          <div style={{ display: 'flex', gap: 8 }}>
            <button
              className="btn-outline"
              onClick={() => setEditingPath(null)}
            >
              <ArrowLeft size={14} /> Back
            </button>
            <button
              className="btn-green"
              onClick={() => void handleSave()}
              disabled={saving}
            >
              {saving ? <Loader2 size={14} className="spin" /> : <Save size={14} />}
              {saving ? 'Saving...' : 'Save File'}
            </button>
          </div>
        </div>
        {error && <div className="alert-error">{error}</div>}
        <textarea
          value={editorContent}
          onChange={(e) => setEditorContent(e.target.value)}
          spellCheck={false}
          style={{
            width: '100%',
            height: 'calc(100vh - 220px)',
            minHeight: 380,
            background: '#141517',
            color: '#e5e7eb',
            fontFamily: 'JetBrains Mono, monospace',
            fontSize: 13,
            lineHeight: 1.55,
            padding: 16,
            borderRadius: 6,
            border: '1px solid #2a2d33',
            resize: 'vertical',
          }}
        />
      </div>
    );
  }

  return (
    <div className="page-container">
      <div className="page-header">
        <h1 className="page-title">Files</h1>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <input
            ref={fileInputRef}
            type="file"
            style={{ display: 'none' }}
            onChange={(e) => void handleUpload(e)}
          />
          <button
            className="btn-green"
            onClick={() => fileInputRef.current?.click()}
            disabled={uploading}
          >
            {uploading ? (
              <Loader2 size={14} className="spin" />
            ) : (
              <Upload size={14} />
            )}
            Upload
          </button>
          <button className="btn-dark" onClick={() => void handleNewFolder()}>
            <FolderPlus size={14} /> New Folder
          </button>
          <button className="btn-outline" onClick={() => void loadDir(cwd)}>
            <RefreshCw size={14} /> Refresh
          </button>
        </div>
      </div>

      {error && <div className="alert-error">{error}</div>}

      {/* Breadcrumbs */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 6,
          background: '#1c1e21',
          color: '#fff',
          padding: '10px 14px',
          borderRadius: '6px 6px 0 0',
          fontSize: 13.5,
          fontWeight: 700,
          flexWrap: 'wrap',
        }}
      >
        <button
          style={{
            background: 'none',
            border: 'none',
            color: '#4ade80',
            fontWeight: 800,
          }}
          onClick={() => void loadDir('')}
        >
          /{server.id}
        </button>
        {breadcrumbs.map((part, i) => {
          const target = breadcrumbs.slice(0, i + 1).join('/');
          return (
            <span key={target} style={{ display: 'inline-flex', gap: 6 }}>
              <span style={{ color: '#6b7280' }}>/</span>
              <button
                style={{
                  background: 'none',
                  border: 'none',
                  color: i === breadcrumbs.length - 1 ? '#fff' : '#9ca3af',
                  fontWeight: 700,
                }}
                onClick={() => void loadDir(target)}
              >
                {part}
              </button>
            </span>
          );
        })}
      </div>

      <div
        style={{
          border: '1px solid #e2e6ea',
          borderTop: 'none',
          borderRadius: '0 0 6px 6px',
          overflow: 'hidden',
        }}
      >
        {loading ? (
          <div style={{ padding: 24, display: 'flex', gap: 8, alignItems: 'center' }}>
            <Loader2 size={16} className="spin" /> Loading files...
          </div>
        ) : entries.length === 0 ? (
          <div style={{ padding: 24, color: '#5f6670', fontSize: 14 }}>
            Empty directory.
          </div>
        ) : (
          entries.map((entry) => (
            <div
              key={entry.path}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '10px 14px',
                borderBottom: '1px solid #eef1f4',
                background: '#fff',
                gap: 12,
              }}
            >
              <button
                onClick={() => void openEntry(entry)}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 10,
                  background: 'none',
                  border: 'none',
                  textAlign: 'left',
                  flex: 1,
                  fontWeight: 600,
                  fontSize: 14,
                  color: '#181a1d',
                }}
              >
                {entry.isDirectory ? (
                  <Folder size={17} color="#26b832" />
                ) : (
                  <File size={17} color="#6b7280" />
                )}
                <span>{entry.name}</span>
              </button>

              <span style={{ fontSize: 12.5, color: '#6b7280', minWidth: 72, textAlign: 'right' }}>
                {entry.isDirectory ? 'Folder' : formatBytes(entry.size)}
              </span>

              <div style={{ display: 'flex', gap: 6 }}>
                {!entry.isDirectory && (
                  <a
                    className="btn-outline"
                    style={{ padding: '4px 8px', textDecoration: 'none' }}
                    href={`/api/servers/${server.id}/files/download?path=${encodeURIComponent(entry.path)}`}
                    title="Download"
                  >
                    <Download size={13} />
                  </a>
                )}
                <button
                  className="btn-outline"
                  style={{ padding: '4px 8px' }}
                  onClick={() => void handleDelete(entry)}
                  title="Delete"
                >
                  <Trash2 size={13} color="#e51c23" />
                </button>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
