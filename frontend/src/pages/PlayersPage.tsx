import {
  Ban,
  Crown,
  Loader2,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
  UserMinus,
  Users,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { api } from '../api';
import type { PlayersData, ServerView } from '../types';

interface PlayersPageProps {
  server: ServerView;
}

type PlayerTab = 'online' | 'whitelist' | 'ops' | 'banned-players' | 'banned-ips';

export function PlayersPage({ server }: PlayersPageProps) {
  const [tab, setTab] = useState<PlayerTab>('online');
  const [data, setData] = useState<PlayersData | null>(null);
  const [loading, setLoading] = useState(true);
  const [inputVal, setInputVal] = useState('');
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    try {
      const res = await api.getPlayers(server.id);
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, [server.id, server.playersOnline]);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inputVal.trim() || tab === 'online') return;
    setError(null);
    try {
      await api.addPlayer(server.id, tab, inputVal.trim(), reason.trim() || undefined);
      setInputVal('');
      setReason('');
      setTimeout(() => void load(), 300);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleRemove = async (
    list: 'whitelist' | 'ops' | 'banned-players' | 'banned-ips',
    target: string
  ) => {
    setError(null);
    try {
      await api.removePlayer(server.id, list, target);
      setTimeout(() => void load(), 300);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleQuickAction = async (
    action: 'kick' | 'op' | 'ban',
    playerName: string
  ) => {
    setError(null);
    try {
      if (action === 'kick') await api.kickPlayer(server.id, playerName);
      if (action === 'op') await api.addPlayer(server.id, 'ops', playerName);
      if (action === 'ban') await api.addPlayer(server.id, 'banned-players', playerName);
      setTimeout(() => void load(), 300);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const tabs: Array<{ id: PlayerTab; label: string; count: number }> = [
    { id: 'online', label: 'Online', count: data?.online.length ?? 0 },
    { id: 'whitelist', label: 'Whitelist', count: data?.whitelist.length ?? 0 },
    { id: 'ops', label: 'OPs', count: data?.ops.length ?? 0 },
    {
      id: 'banned-players',
      label: 'Banned Players',
      count: data?.bannedPlayers.length ?? 0,
    },
    { id: 'banned-ips', label: 'Banned IPs', count: data?.bannedIps.length ?? 0 },
  ];

  return (
    <div className="page-container">
      <div className="page-header">
        <h1 className="page-title">Players</h1>
        <button className="btn-outline" onClick={() => void load()}>
          <RefreshCw size={14} /> Refresh
        </button>
      </div>

      {error && <div className="alert-error">{error}</div>}

      <div style={{ display: 'flex', gap: 8, marginBottom: 18, flexWrap: 'wrap' }}>
        {tabs.map((t) => (
          <button
            key={t.id}
            className={tab === t.id ? 'btn-green' : 'btn-dark'}
            onClick={() => setTab(t.id)}
          >
            {t.label}
            <span
              style={{
                background: 'rgba(0,0,0,0.25)',
                padding: '1px 7px',
                borderRadius: 999,
                fontSize: 11.5,
              }}
            >
              {t.count}
            </span>
          </button>
        ))}
      </div>

      {tab !== 'online' && (
        <form
          onSubmit={handleAdd}
          style={{
            display: 'flex',
            gap: 8,
            marginBottom: 18,
            flexWrap: 'wrap',
            background: '#f4f6f8',
            padding: 12,
            borderRadius: 6,
            border: '1px solid #e2e6ea',
          }}
        >
          <input
            className="option-input"
            style={{ flex: '1 1 220px' }}
            placeholder={
              tab === 'banned-ips'
                ? 'IP address (e.g. 192.168.1.50)...'
                : 'Minecraft username...'
            }
            value={inputVal}
            onChange={(e) => setInputVal(e.target.value)}
            required
          />
          {(tab === 'banned-players' || tab === 'banned-ips') && (
            <input
              className="option-input"
              style={{ flex: '1 1 200px' }}
              placeholder="Reason (optional)..."
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          )}
          <button type="submit" className="btn-green">
            <Plus size={15} /> Add
          </button>
        </form>
      )}

      {loading && !data ? (
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <Loader2 size={18} className="spin" /> Loading players...
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {tab === 'online' &&
            (data?.online.length ? (
              data.online.map((name) => (
                <div key={name} className="option-card">
                  <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                    <img
                      src={`https://mc-heads.net/avatar/${encodeURIComponent(name)}/32`}
                      alt={name}
                      width={32}
                      height={32}
                      style={{ borderRadius: 4, background: '#1c1e21' }}
                    />
                    <div>
                      <div className="option-label">{name}</div>
                      <div className="option-desc" style={{ color: '#198a22' }}>
                        Online now
                      </div>
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <button
                      className="btn-outline"
                      onClick={() => void handleQuickAction('op', name)}
                    >
                      <Crown size={14} /> OP
                    </button>
                    <button
                      className="btn-dark"
                      onClick={() => void handleQuickAction('kick', name)}
                    >
                      <UserMinus size={14} /> Kick
                    </button>
                    <button
                      className="btn-danger"
                      onClick={() => void handleQuickAction('ban', name)}
                    >
                      <Ban size={14} /> Ban
                    </button>
                  </div>
                </div>
              ))
            ) : (
              <div className="option-card" style={{ color: '#5f6670' }}>
                <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <Users size={16} /> No players currently online.
                </span>
              </div>
            ))}

          {(tab === 'whitelist' || tab === 'ops' || tab === 'banned-players') &&
            (() => {
              const items =
                tab === 'whitelist'
                  ? data?.whitelist ?? []
                  : tab === 'ops'
                  ? data?.ops ?? []
                  : data?.bannedPlayers ?? [];
              if (!items.length) {
                return (
                  <div className="option-card" style={{ color: '#5f6670' }}>
                    <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <ShieldCheck size={16} /> List is empty.
                    </span>
                  </div>
                );
              }
              return items.map((p) => (
                <div key={p.uuid + p.name} className="option-card">
                  <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                    <img
                      src={`https://mc-heads.net/avatar/${encodeURIComponent(p.name)}/32`}
                      alt={p.name}
                      width={32}
                      height={32}
                      style={{ borderRadius: 4, background: '#1c1e21' }}
                    />
                    <div>
                      <div className="option-label">{p.name}</div>
                      <div className="option-desc">
                        {p.reason ? `Reason: ${p.reason}` : p.uuid}
                      </div>
                    </div>
                  </div>
                  <button
                    className="btn-danger"
                    onClick={() => void handleRemove(tab, p.name)}
                  >
                    <Trash2 size={14} /> Remove
                  </button>
                </div>
              ));
            })()}

          {tab === 'banned-ips' &&
            (data?.bannedIps.length ? (
              data.bannedIps.map((b) => (
                <div key={b.ip} className="option-card">
                  <div>
                    <div className="option-label">{b.ip}</div>
                    {b.reason && <div className="option-desc">{b.reason}</div>}
                  </div>
                  <button
                    className="btn-danger"
                    onClick={() => void handleRemove('banned-ips', b.ip)}
                  >
                    <Trash2 size={14} /> Unban
                  </button>
                </div>
              ))
            ) : (
              <div className="option-card" style={{ color: '#5f6670' }}>
                No banned IP addresses.
              </div>
            ))}
        </div>
      )}
    </div>
  );
}
