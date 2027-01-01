import { Download, Plus, Power, Server, Smartphone, Square, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { createPortal } from 'react-dom';
import { useAccess } from '../access';
import { api } from '../api';
import { MoveServerModal } from '../components/MoveServerModal';
import { ReceiveServerModal } from '../components/ReceiveServerModal';
import type { ServerView } from '../types';

interface ServersPageProps {
  servers: ServerView[];
  onSelectServer: (id: string) => void;
  onOpenCreate: () => void;
  onDeleted: (id: string) => void;
}

export function ServersPage({
  servers,
  onSelectServer,
  onOpenCreate,
  onDeleted,
}: ServersPageProps) {
  const { can, isAdmin } = useAccess();
  const [movingId, setMovingId] = useState<string | null>(null);
  const [receiving, setReceiving] = useState(false);
  const moving = servers.find((s) => s.id === movingId);

  const handleDelete = async (e: React.MouseEvent, server: ServerView) => {
    e.stopPropagation();
    const confirmed = window.confirm(
      `Delete server "${server.name}" and all its world/config files? This cannot be undone.`
    );
    if (!confirmed) return;
    await api.deleteServer(server.id);
    onDeleted(server.id);
  };

  const handleQuickPower = async (e: React.MouseEvent, server: ServerView) => {
    e.stopPropagation();
    if (server.status === 'online' || server.status === 'starting') {
      await api.stopServer(server.id);
    } else if (server.status === 'offline' || server.status === 'crashed') {
      await api.startServer(server.id);
    }
  };

  return (
    <div className="page-container">
      <div className="page-header">
        <h1 className="page-title">Servers</h1>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {isAdmin && (
            <button
              className="btn-outline"
              onClick={() => setReceiving(true)}
              title="Move a server here from another device"
            >
              <Download size={16} />
              Receive
            </button>
          )}
          {can('create') && (
            <button className="btn-green" onClick={onOpenCreate}>
              <Plus size={16} />
              Create Server
            </button>
          )}
        </div>
      </div>

      {servers.length === 0 ? (
        <div
          style={{
            background: '#1c1e21',
            color: '#fff',
            borderRadius: 8,
            padding: '48px 24px',
            textAlign: 'center',
          }}
        >
          <Server size={44} color="#26b832" style={{ marginBottom: 14 }} />
          <h2 style={{ fontSize: 22, fontWeight: 800, marginBottom: 8 }}>
            No Minecraft servers yet
          </h2>
          <p
            style={{
              color: '#9ca3af',
              fontSize: 14.5,
              maxWidth: 420,
              margin: '0 auto 22px auto',
              lineHeight: 1.5,
            }}
          >
            Create your first local Minecraft server with Vanilla, Paper, or
            Fabric — Java and server files will be set up automatically.
          </p>
          {can('create') && (
            <button className="btn-green" onClick={onOpenCreate}>
              <Plus size={16} />
              Create Your First Server
            </button>
          )}
        </div>
      ) : (
        <div className="servers-grid">
          {servers.map((s) => {
            const running = s.status === 'online' || s.status === 'starting';
            return (
              <div
                key={s.id}
                className={`server-list-card ${s.status}`}
                onClick={() => onSelectServer(s.id)}
              >
                <div>
                  <div style={{ fontSize: 18, fontWeight: 800 }}>{s.name}</div>
                  <div
                    style={{
                      fontSize: 13,
                      color: '#9ca3af',
                      marginTop: 4,
                      display: 'flex',
                      gap: 12,
                      flexWrap: 'wrap',
                    }}
                  >
                    <span>{s.address}</span>
                    <span>
                      {s.software.toUpperCase()} {s.version}
                    </span>
                    <span>{s.memoryMb} MB RAM</span>
                  </div>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <span
                    style={{
                      fontSize: 12.5,
                      fontWeight: 700,
                      padding: '4px 10px',
                      borderRadius: 999,
                      background:
                        s.status === 'online'
                          ? 'rgba(38,184,50,0.2)'
                          : s.status === 'offline' || s.status === 'crashed'
                          ? 'rgba(229,28,35,0.2)'
                          : 'rgba(230,145,0,0.25)',
                      color:
                        s.status === 'online'
                          ? '#4ade80'
                          : s.status === 'offline' || s.status === 'crashed'
                          ? '#f87171'
                          : '#fbbf24',
                      textTransform: 'capitalize',
                    }}
                  >
                    {s.status}
                  </span>
                  {can(running ? 'stop' : 'start') && (
                    <button
                      className={running ? 'btn-danger' : 'btn-green'}
                      onClick={(e) => handleQuickPower(e, s)}
                      disabled={
                        s.status === 'installing' || s.status === 'stopping'
                      }
                      title={running ? 'Stop server' : 'Start server'}
                    >
                      {running ? <Square size={14} /> : <Power size={14} />}
                      {running ? 'Stop' : 'Start'}
                    </button>
                  )}
                  {isAdmin && (
                    <button
                      className="btn-dark"
                      onClick={(e) => {
                        e.stopPropagation();
                        setMovingId(s.id);
                      }}
                      disabled={s.status === 'installing' || s.status === 'stopping'}
                      title="Move to another device"
                    >
                      <Smartphone size={14} />
                      Move
                    </button>
                  )}
                  {can('delete') && (
                    <button
                      className="btn-dark"
                      onClick={(e) => handleDelete(e, s)}
                      title="Delete server"
                    >
                      <Trash2 size={14} color="#f87171" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* The animated page would cut off a window placed inside it */}
      {moving &&
        createPortal(
          <MoveServerModal
            server={moving}
            onClose={() => setMovingId(null)}
            onDeleted={onDeleted}
          />,
          document.body
        )}
      {receiving &&
        createPortal(
          <ReceiveServerModal
            onClose={() => setReceiving(false)}
            onOpenServer={onSelectServer}
          />,
          document.body
        )}
    </div>
  );
}
