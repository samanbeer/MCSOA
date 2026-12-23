import { Check, Copy, FileText, RefreshCw, Search } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api } from '../api';
import type { LogFileInfo, ServerView } from '../types';

interface LogsPageProps {
  server: ServerView;
}

export function LogsPage({ server }: LogsPageProps) {
  const [files, setFiles] = useState<LogFileInfo[]>([]);
  const [selectedFile, setSelectedFile] = useState<string>('');
  const [content, setContent] = useState<string>('');
  const [filter, setFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [copied, setCopied] = useState(false);

  const loadFiles = async () => {
    setLoading(true);
    try {
      const list = await api.listLogs(server.id);
      setFiles(list);
      const nextFile =
        list.find((f) => f.name === selectedFile)?.name ?? list[0]?.name ?? '';
      setSelectedFile(nextFile);
      if (nextFile) {
        const res = await api.readLog(server.id, nextFile);
        setContent(res.content);
      } else {
        setContent('');
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadFiles();
  }, [server.id]);

  const handleSelectFile = async (name: string) => {
    setSelectedFile(name);
    if (!name) return;
    setLoading(true);
    try {
      const res = await api.readLog(server.id, name);
      setContent(res.content);
    } finally {
      setLoading(false);
    }
  };

  const lines = content ? content.split(/\r?\n/) : [];
  const filteredLines = filter.trim()
    ? lines.filter((l) => l.toLowerCase().includes(filter.trim().toLowerCase()))
    : lines;

  const handleCopy = () => {
    void navigator.clipboard?.writeText(content);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  return (
    <div className="page-container">
      <div className="page-header">
        <h1 className="page-title">Log</h1>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <select
            className="option-select"
            value={selectedFile}
            onChange={(e) => void handleSelectFile(e.target.value)}
            disabled={files.length === 0}
          >
            {files.length === 0 ? (
              <option value="">No logs yet</option>
            ) : (
              files.map((f) => (
                <option key={f.name} value={f.name}>
                  {f.name} ({Math.max(1, Math.round(f.size / 1024))} KB)
                </option>
              ))
            )}
          </select>

          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 6,
              background: '#f4f6f8',
              border: '1px solid #cfd5dc',
              borderRadius: 4,
              padding: '5px 10px',
            }}
          >
            <Search size={14} color="#5f6670" />
            <input
              style={{
                border: 'none',
                background: 'transparent',
                outline: 'none',
                fontSize: 13,
                width: 160,
              }}
              placeholder="Search log..."
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
            />
          </div>

          <button className="btn-outline" onClick={() => void loadFiles()}>
            <RefreshCw size={14} /> Refresh
          </button>

          <button
            className="btn-green"
            onClick={handleCopy}
            disabled={!content}
          >
            {copied ? <Check size={14} /> : <Copy size={14} />}
            {copied ? 'Copied' : 'Copy'}
          </button>
        </div>
      </div>

      <div className="terminal-box">
        {loading ? (
          <div style={{ color: '#9ca3af' }}>Loading log file...</div>
        ) : filteredLines.length === 0 ? (
          <div style={{ color: '#6b7280', display: 'flex', alignItems: 'center', gap: 8 }}>
            <FileText size={16} />
            {files.length === 0
              ? 'No log files exist yet. Start the server to generate logs/latest.log.'
              : 'No matching lines.'}
          </div>
        ) : (
          filteredLines.map((line, i) => {
            const cls = /\/ERROR\]|Exception/i.test(line)
              ? 'console-line-error'
              : /\/WARN\]/i.test(line)
              ? 'console-line-warn'
              : '';
            return (
              <div key={i} className={cls}>
                {line}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
