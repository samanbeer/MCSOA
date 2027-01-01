import { Power, RotateCw, Send, Square, Trash2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useAccess } from '../access';
import { api } from '../api';
import type { ConsoleLine, ServerView } from '../types';

interface ConsolePageProps {
  server: ServerView;
  lines: ConsoleLine[];
  onSendCommand: (command: string) => void;
}

function classifyLine(line: ConsoleLine): string {
  if (line.stream === 'system') return 'console-line-system';
  if (line.stream === 'stderr') return 'console-line-stderr';
  if (/\/ERROR\]|ERROR:|Exception/i.test(line.text)) return 'console-line-error';
  if (/\/WARN\]|WARN:/i.test(line.text)) return 'console-line-warn';
  return '';
}

export function ConsolePage({
  server,
  lines,
  onSendCommand,
}: ConsolePageProps) {
  const { can } = useAccess();
  const [command, setCommand] = useState('');
  const [history, setHistory] = useState<string[]>([]);
  const [historyIdx, setHistoryIdx] = useState(-1);
  const [autoScroll, setAutoScroll] = useState(true);
  const termRef = useRef<HTMLDivElement>(null);

  const isRunning = server.status === 'online' || server.status === 'starting';

  useEffect(() => {
    if (autoScroll && termRef.current) {
      requestAnimationFrame(() => {
        if (termRef.current) {
          termRef.current.scrollTop = termRef.current.scrollHeight;
        }
      });
    }
  }, [lines, autoScroll]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = command.trim();
    if (!trimmed || !isRunning) return;
    onSendCommand(trimmed);
    setHistory((prev) => [trimmed, ...prev.slice(0, 49)]);
    setHistoryIdx(-1);
    setCommand('');
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (history.length === 0) return;
      const nextIdx = Math.min(history.length - 1, historyIdx + 1);
      setHistoryIdx(nextIdx);
      setCommand(history[nextIdx]);
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (historyIdx <= 0) {
        setHistoryIdx(-1);
        setCommand('');
      } else {
        const nextIdx = historyIdx - 1;
        setHistoryIdx(nextIdx);
        setCommand(history[nextIdx]);
      }
    }
  };

  return (
    <div className="page-container">
      <div className="page-header">
        <h1 className="page-title">Console</h1>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <label
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              fontSize: 13,
              fontWeight: 600,
              marginRight: 6,
              cursor: 'pointer',
            }}
          >
            <input
              type="checkbox"
              checked={autoScroll}
              onChange={(e) => setAutoScroll(e.target.checked)}
            />
            Auto-scroll
          </label>

          {!isRunning ? (
            <button
              className="btn-green"
              onClick={() => void api.startServer(server.id)}
              disabled={server.status === 'installing' || !can('start')}
            >
              <Power size={14} /> Start
            </button>
          ) : (
            <>
              <button
                className="btn-danger"
                onClick={() => void api.stopServer(server.id)}
                disabled={!can('stop')}
              >
                <Square size={13} /> Stop
              </button>
              <button
                className="btn-dark"
                onClick={() => void api.restartServer(server.id)}
                disabled={!can('stop')}
              >
                <RotateCw size={14} /> Restart
              </button>
            </>
          )}

          <button
            className="btn-outline"
            onClick={() => void api.clearConsole(server.id)}
            disabled={!can('console')}
            title="Clear console view"
          >
            <Trash2 size={14} /> Clear
          </button>
        </div>
      </div>

      <div className="terminal-box" ref={termRef}>
        {lines.length === 0 ? (
          <div style={{ color: '#6b7280' }}>
            Console is empty. Start the server to see live output here.
          </div>
        ) : (
          lines.map((l) => (
            <div key={l.id} className={classifyLine(l)}>
              {l.parts
                ? l.parts.map((part, i) => (
                    <span
                      key={i}
                      style={{
                        color: part.color,
                        fontWeight: part.bold ? 700 : undefined,
                        fontStyle: part.italic ? 'italic' : undefined,
                        textDecoration: part.underline ? 'underline' : undefined,
                      }}
                    >
                      {part.text}
                    </span>
                  ))
                : l.text}
            </div>
          ))
        )}
      </div>

      <form className="console-input-bar" onSubmit={handleSubmit}>
        <span
          style={{
            color: '#26b832',
            fontFamily: 'JetBrains Mono, monospace',
            fontWeight: 700,
            paddingLeft: 4,
          }}
        >
          &gt;
        </span>
        <input
          value={command}
          onChange={(e) => setCommand(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder={
            isRunning
              ? 'Type a server command (e.g. list, say hello, op Player)...'
              : 'Server is offline — start it to send commands'
          }
          disabled={!isRunning || !can('console')}
        />
        <button
          type="submit"
          className="btn-green"
          disabled={!isRunning || !command.trim()}
        >
          <Send size={14} /> Send
        </button>
      </form>
    </div>
  );
}
